import { integer, sqliteTable, text,primaryKey,uniqueIndex } from "drizzle-orm/sqlite-core";
export const registry = sqliteTable("registry", {
 id:text("id").primaryKey(), code:text("code").notNull().unique(), ref:text("ref").notNull().unique(),
 requestId:text("request_id").notNull().unique(), created:text("created").notNull(),
 rev:integer("rev").notNull(), doc:text("doc").notNull(), last:text("last").notNull(),
 brief:text("brief").notNull()
});
export const audit = sqliteTable("audit", {
 id:text("id").notNull(), rev:integer("rev").notNull(), event:text("event").notNull()
},t=>[primaryKey({columns:[t.id,t.rev]})]);
export const results = sqliteTable("results", {
 id:text("id").notNull(), part:integer("part").notNull(), data:text("data").notNull()
},t=>[primaryKey({columns:[t.id,t.part]})]);
export const documents = sqliteTable("documents", {
 number:text("number").primaryKey(), id:text("id").notNull(), version:integer("version").notNull(),
 doc:text("doc").notNull()
},t=>[uniqueIndex("version_per_draw").on(t.id,t.version)]);
