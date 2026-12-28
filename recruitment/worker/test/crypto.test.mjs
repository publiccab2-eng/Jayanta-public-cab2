import test from "node:test";
import assert from "node:assert/strict";
import { parseEncryptionKey, encryptChunks, decryptChunks, STATUS_TRANSITIONS, matchesFileSignature } from "../src/index.mjs";

test("accepts 32-byte hex and base64url keys",()=>{
 assert.equal(parseEncryptionKey("a".repeat(64)).length,32);
 assert.equal(parseEncryptionKey("AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA").length,32);
 assert.throws(()=>parseEncryptionKey("too-short"));
});
test("terminal statuses cannot be reopened",()=>{
 assert.equal(STATUS_TRANSITIONS.pending.has("document_review"),true);
 assert.equal(STATUS_TRANSITIONS.pending.has("joined"),false);
 assert.equal(STATUS_TRANSITIONS.rejected.size,0);
 assert.equal(STATUS_TRANSITIONS.joined.size,0);
});
test("AES-GCM chunk round-trip preserves document bytes",async()=>{
 const key=new Uint8Array(32).fill(7),input=new Uint8Array(420000);
 for(let i=0;i<input.length;i++)input[i]=i%251;
 const encrypted=await encryptChunks(input,key);assert.equal(encrypted.length,3);
 const decode=s=>Uint8Array.from(atob(s.replace(/-/g,"+").replace(/_/g,"/")+"=".repeat((4-s.length%4)%4)),c=>c.charCodeAt(0));
 const rows=encrypted.map(c=>({chunk_index:c.index,iv:decode(c.iv),encrypted_bytes:decode(c.data)}));
 assert.deepEqual(await decryptChunks(rows,key),input);
});
test("each encrypted chunk gets a distinct random IV",async()=>{
 const chunks=await encryptChunks(new Uint8Array(400000).fill(3),new Uint8Array(32).fill(2));
 assert.notEqual(chunks[0].iv,chunks[1].iv);
});

test("document MIME type must match file magic bytes",()=>{
 assert.equal(matchesFileSignature(new TextEncoder().encode("%PDF-1.7"),"application/pdf"),true);
 assert.equal(matchesFileSignature(new Uint8Array([0xff,0xd8,0xff,0x00]),"image/jpeg"),true);
 assert.equal(matchesFileSignature(new Uint8Array([137,80,78,71,13,10,26,10]),"image/png"),true);
 assert.equal(matchesFileSignature(new TextEncoder().encode("<html>"),"application/pdf"),false);
});
