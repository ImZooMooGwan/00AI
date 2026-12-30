// Searchable A4 PDF. Each document embeds only the glyphs it actually uses.
// The source outlines are prepared by vendor/font-build.py under SIL OFL 1.1.
(() => {
  'use strict';
  const enc = new TextEncoder();
  const bytes = s => typeof s === 'string' ? enc.encode(s) : s;
  function join(list) {
    const chunks = list.map(bytes);
    const result = new Uint8Array(chunks.reduce((n, v) => n + v.length, 0));
    let offset = 0;
    for (const chunk of chunks) { result.set(chunk, offset); offset += chunk.length; }
    return result;
  }
  let glyphMap;
  async function loadFace() {
    if (glyphMap) return glyphMap;
    const data = Uint8Array.from(atob(globalThis.SelectionKRData), ch => ch.charCodeAt(0));
    const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
    const map = new Map();
    for (let x = 0; x < data.length;) {
      const u = dv.getUint16(x), width = dv.getUint16(x + 2), n = dv.getUint16(x + 4);
      x += 6;
      map.set(u, {width, program:data.subarray(x,x+n)});
      x += n;
    }
    glyphMap = map;
    return map;
  }

  const u16 = n => [n >>> 8 & 255, n & 255];
  const u32 = n => [n >>> 24, n >>> 16 & 255, ...u16(n)];
  const integer = n => [29, ...u32(n)];
  const hex = n => n.toString(16).toUpperCase().padStart(4,'0');
  function cffIndex(chunks) {
    if (!chunks.length) return new Uint8Array(2);
    const offsets = new Uint8Array(3 + 4*(chunks.length+1)), dv = new DataView(offsets.buffer);
    dv.setUint16(0,chunks.length);
    offsets[2] = 4;
    let n = 1;
    dv.setUint32(3,n);
    chunks.forEach((chunk,i) => { n += chunk.length; dv.setUint32(7+4*i,n); });
    return join([offsets,...chunks]);
  }
  const fontName = 'SELKOR+SelectionKR';
  // One FD, Identity CID order. DICT integers use fixed width so offsets are stable.
  function fontFile(glyphs) {
    const n = glyphs.length + 1;
    const name = cffIndex([fontName]);
    const strs = cffIndex(['Adobe','Identity','SelectionKR']);
    const top = (cs=0, chars=0, fd=0, select=0) => cffIndex([[
      ...integer(391),...integer(392),139,12,30,
      ...integer(-1002),...integer(-1048),...integer(2928),...integer(1808),5,
      ...integer(n),12,34, ...integer(cs),15, ...integer(chars),17,
      ...integer(fd),12,36,...integer(select),12,37
    ]]);
    const fdArray = (offset=0) => cffIndex([[...integer(393),12,38,141,...integer(offset),18]]);
    const charset = new Uint8Array(1+(n-1)*2), dv = new DataView(charset.buffer);
    for (let cid=1; cid<n; cid++) dv.setUint16(2*cid-1,cid);
    const selector = new Uint8Array(n+1);
    const charstrings = cffIndex([[14], ...glyphs.map(g => g.program)]);
    const charsetOffset = 4+name.length+top().length+strs.length+2;
    const selectOffset = charsetOffset + charset.length;
    const stringsOffset = selectOffset + selector.length;
    const fdOffset = stringsOffset + charstrings.length;
    return join([[1,0,4,4], name, top(charsetOffset,stringsOffset,fdOffset,selectOffset), strs, [0,0],
      charset, selector, charstrings, fdArray(fdOffset + fdArray().length), [139,20]]);
  }
  function toUnicode(glyphs) {
    let s = '/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n/CMapName /SelectionKR-UCS def\n/CMapType 2 def\n1 begincodespacerange\n<0000> <FFFF>\nendcodespacerange\n';
    for (let a=0;a<glyphs.length;a+=90) {
      const g = glyphs.slice(a,a+90);
      s += g.length+' beginbfchar\n';
      g.forEach(({unicode},i) => { s += '<'+hex(a+i+1)+'> <'+hex(unicode)+'>\n'; });
      s+='endbfchar\n';
    }
    return s+'endcmap\nCMapName currentdict /CMap defineresource pop\nend\nend';
  }
  function writePDF(pages, glyphs) {
    const objects = [null];
    function stream(s, opts='') {
      const b=bytes(s);
      return join(['<< /Length '+b.length+' '+opts+' >>\nstream\n', b, '\nendstream']);
    }
    objects.push('<< /Type /Catalog /Pages 2 0 R /Lang (ko-KR) >>',
      '<< /Type /Pages /Count '+pages.length+' /Kids ['+pages.map((_,i)=>(8+i*2)+' 0 R').join(' ')+'] >>',
      '<< /Type /Font /Subtype /Type0 /BaseFont /'+fontName+' /Encoding /Identity-H /DescendantFonts [4 0 R] /ToUnicode 7 0 R >>',
      '<< /Type /Font /Subtype /CIDFontType0 /BaseFont /'+fontName+' /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor 5 0 R /DW 1000 /W [1 ['+glyphs.map(g=>g.width).join(' ')+']] >>',
      '<< /Type /FontDescriptor /FontName /'+fontName+' /Flags 4 /FontBBox [-1002 -1048 2928 1808] /ItalicAngle 0 /Ascent 880 /Descent -120 /CapHeight 733 /StemV 88 /FontFile3 6 0 R >>',
      stream(fontFile(glyphs),'/Subtype /CIDFontType0C'), stream(toUnicode(glyphs))
    );
    pages.forEach((page,i) => {
      objects.push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.28 841.89] /Resources << /Font << /F1 3 0 R >> >> /Contents '+(9+i*2)+' 0 R >>', stream(page.join('\n')));
      pages[i]=null;
    });
    const header=bytes('%PDF-1.7\n%\u00e2\u00e3\u00cf\u00d3\n');
    const chunks=[header], refs=['0000000000 65535 f \n'];
    let at=header.length;
    for(let i=1;i<objects.length;i++) {
      refs.push(String(at).padStart(10,'0')+' 00000 n \n');
      const obj=join([i+' 0 obj\n',objects[i],'\nendobj\n']);
      chunks.push(obj); at+=obj.length;
      objects[i]=null;
    }
    chunks.push('xref\n0 '+objects.length+'\n'+refs.join('')+'trailer\n<< /Size '+objects.length+' /Root 1 0 R >>\nstartxref\n'+at+'\n%%EOF\n');
    return join(chunks);
  }
  const A4H=841.89, L=39, R=556.28, W=R-L, BOTTOM=772;
  const navy='0.055 0.157 0.275', text='0.092 0.208 0.31', blue='0.09 0.314 0.736',
        teal='0.01 0.393 0.358', gray='0.255 0.353 0.447', line='0.78 0.831 0.883',
        pale='0.927 0.953 0.982', whitesmoke='0.96 0.972 0.985', white='1 1 1';
  const decimal = x => String(Math.round(x*1000)/1000);
  const clean = value => String(value??'').normalize('NFC').replace(/[\u0000-\u001F\u007F\u00A0\u2000-\u200F\u2028-\u202F\u2060-\u206F\uFEFF]/g,' ');
  const count = x => Number(x).toLocaleString('en-US');

  globalThis.checkPDFText = async function(values){
    const face=await loadFace()
    for (const s of values) for (const c of clean(s)) if(!face.has(c.codePointAt(0)))throw Error('PDF에서 지원하지 않는 글자 “'+c+'”가 있습니다. 공개 표시를 변경한 후 다시 확인하세요.')
  }
  globalThis.makePDF = async function makePDF(d) {
    const face=await loadFace(), used=new Map(), glyphs=[], pages=[];
    let pg, y=0;
    function glyph(c) {
      if (!used.has(c)) {
        const u=c.codePointAt(0), found=face.get(u);
        if (!found) throw Error('PDF에 지원되지 않는 문자가 있습니다. 공개 표기를 수정하세요. (U+'+hex(u)+')');
        const g={unicode:u,...found,cid:hex(glyphs.length+1)};
        used.set(c,g); glyphs.push(g);
      }
      return used.get(c);
    }
    function width(s,pt) {
      let n=0;
      for(const c of clean(s)) n+=glyph(c).width;
      return n/1000*pt;
    }
    function split(s,max,pt) {
      const lines=[];
      let w=0, t='';
      for(const c of clean(s)) {
        const cw=glyph(c).width*pt/1000;
        if(t && w+cw>max){lines.push(t); t=''; w=0;}
        t+=c; w+=cw;
      }
      lines.push(t);
      return lines;
    }
    function tx(x,base,s,pt=9,color=text,bold=false,align=0) {
      s=clean(s);
      if(!s)return;
      let t='', w=0;
      for(const c of s){const g=glyph(c); t+=g.cid; w+=g.width;}
      const left=x-align*w*pt/1000;
      if(left<L-.25||left+w*pt/1000>R+.25 ||base>819) throw Error('PDF 표시 범위를 초과했습니다. 긴 공개 항목을 줄이세요.');
      pg.push('q '+color+' rg '+(bold?color+' RG '+decimal(pt*.032)+' w 1 j ':'')+
       'BT /F1 '+decimal(pt)+' Tf '+(bold?'2 Tr ':'')+decimal(left)+' '+decimal(A4H-base)+' Td <'+t+'> Tj ET Q');
    }
    function fitted(x,base,s,pt,max,c,bold=false,a=0) {
      tx(x,base,s,Math.min(pt,pt*max/Math.max(.1,width(s,pt))),c,bold,a);
    }
    function rect(x,top,w,h,c) {
      pg.push(c+' rg '+[x,A4H-top-h,w,h].map(decimal).join(' ')+' re f');
    }
    function rule(top,c=line,h=.6){rect(L,top,W,h,c);}
    const mock=!!d.mock, online=!!d.online;
    const heading=online&&!mock?'추첨 결과 인증서':'추첨 결과 확인서';
    const badge=mock?(online?'온라인 모의 발급':'모의 추첨'):(online?'온라인 발급':'오프라인 자체 확인');
    const mark=mock?'모의 추첨 · 실제 선발 효력 없음':(online?'온라인 발급 · 등록 내역 확인용':'오프라인 · 자체 확인용');
    const orderOnly=!!d.orderOnly, counts=d.counts, groups=d.groups||[], heads=d.heads||[], rows=d.rows||[];
    function page() {
      pg=[]; pages.push(pg);
      [5,10,15].forEach((n,i)=>rect(L+i*5,35-n,3.2,n,i===2?teal:blue));
      tx(L+21,34, '무작위 선정 시스템',10,navy,true);
      tx(R,34,mark,9.3,teal,true,1);
      rule(46,navy,1.2);
      y=67;
    }
    function newDetail() {
      page();
      tx(L,79,'추첨 세부 정보',17,navy,true);
      fitted(R,78,d.title,9.5,W-155,gray,false,1);
      y=100;
    }
    function room(h) {
      if (h>672)throw Error('한 페이지에 담기 어려운 긴 항목이 있습니다. 공개 표기를 줄이세요.');
      if (y+h>BOTTOM)newDetail();
    }
    function section(num,title,tip) {
      tx(L,y+11,num,9.5,blue,true);
      tx(L+23,y+11,title,11.8,navy,true);
      if(tip)fitted(R,y+11,tip,8.5,W-185,gray,false,1);
      rule(y+20,navy,.8); y+=21;
    }
    function qrBox(matrix,x,top,sz) {
      const grid=matrix.length, scale=sz/(grid+8);
      rect(x,top,sz,sz,white);
      pg.push('0 0 0 rg');
      for (let i=0;i<grid;i++) {
        const row=matrix[i];
        if(!row||row.length!==grid) throw Error('QR 이미지 형식을 확인하세요.');
        for(let j=0;j<grid;) {
          if(!row[j]){j++;continue;}
          const start=j;
          while(j<grid&&row[j])j++;
          pg.push([x+scale*(4+start),A4H-top-scale*(i+5),scale*(j-start)+.012,scale+.012].map(decimal).join(' ')+' re');
        }
      }
      pg.push('f');
    }

    page();
    tx(L,85,heading,23,navy,true);
    fitted(R,84,d.number,10.5,256,blue,true,1);
    y=101;
    for(const row of split(d.title,W-1,12.3)){tx(L,y+9,row,12.3,text);y+=17;}
    y+=9;
    const summary=orderOnly?['전체 등록','제외','추첨 대상','순번 배정','','미배정']:['전체 등록','제외','추첨 대상','본선정','예비','미선정'];
    const sw=W/(orderOnly?5:6);
    rect(L,y,W,55,pale);
    let sx=L;
    summary.forEach((title,i)=>{
      if(!title) return;
      if(i)rect(sx,y+11,.6,33,line);
      tx(sx+sw/2,y+18,title,8.6,gray,false,.5);
      fitted(sx+sw/2,y+42,count(counts[i])+(d.unit||'명'),14.5,sw-7,i===3?blue:navy,true,.5);
      sx+=sw;
    });
    y+=71;
    section('01','추첨 개요',badge+'  /  '+(online?'추첨 시각은 서버 기준':'추첨 시각은 기기 기준'));
    const description=[
      ['주최 기관',d.org,'회차', '제'+d.round+'회 · '+(d.action||'신규 추첨')],
      ['추첨 일시',d.time,'최초 발급',d.firstIssued||d.issued],
      ['추첨 방법',d.method,'추첨 ID',String(d.drawId||'').slice(0,18)],
      ['처리 규칙',d.algorithm,'버전','선정 시스템 2.0 · 문서 '+(d.version||1)]
    ];
    if(d.version>1)description.push(['정정 발급',d.issued,'이전 문서',d.previous||'기록 확인'])
    if(online)description.push(['확인코드',d.code,'난수 정보',d.beacon||'개발용 모의 발급']);
    for(const [a,b,c,e] of description){
      const aa=split(b,201,9.1), bb=split(e,173,9.1);
      const h=23+(Math.max(aa.length,bb.length)-1)*12.5;
      room(h);
      tx(L+3,y+15,a,8.7,gray);
      tx(L+278,y+15,c,8.7,gray);
      aa.forEach((s,i)=>tx(L+67,y+15+12.5*i,s,9.1,text,true));
      bb.forEach((s,i)=>tx(L+343,y+15+12.5*i,s,9.1,text,true));
      y+=h; rule(y);
    }
    y+=17;
    const hasQR=online && d.url && d.qr?.length;
    const scope=online?'무작위 선정 시스템의 전자서명은 이 서비스의 발급 기록을 확인합니다. 인쇄 내용은 조회 결과와 비교하고, 전자 파일은 조회 화면에서 원본과 대조하세요.':
      '실행 시각은 기기 기준입니다. 별도 추첨 여부와 신청 자격은 이 문서의 확인 범위에 포함되지 않습니다.';
    const notice=mock?'모의 추첨 결과입니다. 선발이나 자격 증빙에 사용할 수 없습니다.':scope;
    const notes=[notice];
    if (d.note) notes.push(d.note);
    if (!rows.length&&!d.note?.includes('요약')) notes.push('요약본입니다. 공개 명단을 수록하지 않았습니다.');
    if (online&&d.url)notes.push(d.url);
    const lineWidth=W-(hasQR?128:29);
    const lines=notes.flatMap(s=>online&&s===d.url&&width(s,7.6)<=lineWidth ? [s] : split(s,lineWidth,8.7));
    const noteHeight=Math.max(hasQR?108:48,36+lines.length*13);
    room(noteHeight);
    rect(L,y,W,noteHeight,'0.936 0.967 0.961');
    rect(L,y,2.4,noteHeight,teal);
    tx(L+13,y+17,online?'QR 코드로 추첨 결과와 발급 상태 확인':'확인 범위',9.5,teal,true);
    lines.forEach((s,i)=>fitted(L+13,y+34+i*13,s,8.7,lineWidth,text));
    if(hasQR)qrBox(d.qr,R-101,y+(noteHeight-94)/2,94);
    y+=noteHeight+16;
    let counter=2;
    function sec(title,tip){section(String(counter++).padStart(2,'0'),title,tip);}
    function groupHeader(continued=false) {
      if(continued)section(String(counter-1).padStart(2,'0'),'유형별 결과 · 계속','배정 순번은 유형 내 기준');
      else sec('유형별 결과','전체 '+count(groups.length)+'개 유형');
      const labels=orderOnly?['모집유형','대상 인원','배정 인원','','미배정']:['모집유형','대상 인원','본선정','예비','미선정'];
      [L+5,R-230,R-143,R-74,R-5].forEach((x,i)=>{if(labels[i]) tx(x,y+14,labels[i],8.9,gray,false,i?1:0);});
      y+=21;rule(y);
    }
    if(groups.length) {
      // For many groups reserve the first page for evidence and put the table after it.
      if(groups.length<=3){
        room(42+groups.length*22);
        groupHeader();
        printGroups();
      }
    }
    function printGroups() {
      for(const [name,n,a,b] of groups) {
        const ln=split(name,210,9.5), h=21+12.5*(ln.length-1);
        if(h>620)throw Error('PDF에 표시할 모집유형 이름이 너무 깁니다.');
        if(y+h>BOTTOM){newDetail();groupHeader(true);}
        ln.forEach((s,i)=>tx(L+5,y+14+i*12.5,s,9.5));
        [n,a,b,n-a-(b||0)].forEach((n,i)=>{
          if(orderOnly&&i===2)return;
          tx([R-230,R-143,R-74,R-5][i],y+14,count(n),9.5,i===1?blue:text,i===1,1);
        });
        y+=h;rule(y);
      }
      y+=17;
    }
    room(121);
    sec('파일 검증값','SHA-256  /  공개 엑셀은 저장된 파일 기준');
    ['명단 봉인','조건 봉인','결과 봉인','공개 엑셀'].forEach((label,i)=>{
      tx(L+4,y+14,label,8.8,gray,true);
      fitted(L+78,y+14,d.hashes[i],9.15,W-80,text);
      y+=21.5;rule(y);
    });
    y+=16;

    const cover=pg, coverY=y;
    if(groups.length>3) {
      newDetail();
      groupHeader();
      printGroups();
    }
    // The annex is paginated with the actual measured row heights, including wrapped rows.
    const extraPages=pages.length;
    if(rows.length) {
      const weights=({1:[100],2:[43,57],3:[39,26,35],4:[28,20,24,28],5:[25,14,17,19,25]})[heads.length]||heads.map(()=>100/heads.length);
      if(!heads.length)throw Error('PDF 명단에 열 이름이 없습니다.');
      let rx=L;
      const columns=weights.map((w,i)=>{
        const size=W*w/100, x=rx;
        rx+=size;
        return {size,align:i?.5:0,center:x+(i?size/2:11)};
      });
      const tableName=orderOnly?'순번 배정 명단':'추첨 결과 명단';
      let idx=0;
      while(idx<rows.length) {
        const first=idx;
        page();
        tx(L,79,tableName,17.7,navy,true);
        const titles=split(d.title,W-2,9.4);
        y=101;
        for(const line of titles){tx(L,y,line,9.4,gray);y+=13;}
        y+=4;
        rect(L,y,W,24,navy);
        columns.forEach(({center,size,align},i)=>fitted(center,y+16,heads[i],9.4,size-17,white,true,align));
        y+=24;
        while(idx<rows.length) {
          const r=rows[idx];
          if(!Array.isArray(r)||r.length!==columns.length)throw Error('PDF 명단의 열 개수를 확인하세요.');
          const cells=columns.map(({size},i)=>split(r[i],size-20,9.6));
          const h=21.5+(Math.max(...cells.map(s=>s.length))-1)*13;
          if(y+h>748) {
            if(first===idx)throw Error('PDF 명단에 한 쪽을 넘는 긴 항목이 있습니다.');
            break;
          }
          if((idx-first)%2)rect(L,y,W,h,whitesmoke);
          if(idx>first&&heads.length>=3&&r[0]!==rows[idx-1][0]&&/유형|그룹|구분/.test(heads[0]))rule(y,teal,1);
          columns.forEach(({center,align},i)=>{
            cells[i].forEach((s,j)=>tx(center,y+14.5+13*j,s,9.6,i===columns.length-1?blue:text,false,align));
          });
          y+=h;
          rule(y,line,.45);
          idx++;
        }
        tx(L,y+18,'전체 '+count(rows.length)+'건 중 '+count(first+1)+'–'+count(idx)+'번째',8.5,gray);
        tx(R,y+18,idx===rows.length?'명단 끝':'다음 쪽에 계속',8.5,gray,true,1);
      }
      const size=pages.length-extraPages;
      for(let i=0;i<size;i++) {
        pg=pages[extraPages+i];
        tx(R,78,'붙임  '+(i+1)+' / '+size,9.5,blue,true,1);
      }
      if (coverY<=779) {
        pg=cover;
        tx(R,Math.max(coverY,762),'붙임    '+tableName+'   '+count(size)+'쪽',9.1,navy,true,1);
      }
    }
    pages.forEach((p,i)=>{
      pg=p;
      rule(788,navy,.85);
      tx(L,808,heading+'   /   '+badge,8.6,gray);
      fitted(R-89,808,'발급번호  '+d.number,8.65,248,gray,false,1);
      tx(R,808,String(i+1).padStart(2,'0')+' / '+String(pages.length).padStart(2,'0'),9.3,navy,true,1);
    });
    return writePDF(pages,glyphs);
  };
})();
