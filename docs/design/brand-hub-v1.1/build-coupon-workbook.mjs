// Package Reorder’s actual parsers with browser equivalents for Buffer and SHA-256.
import {build} from 'esbuild';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {readFile} from 'node:fs/promises';
const here=path.dirname(fileURLToPath(import.meta.url)),root=path.resolve(here,'../../..');
await build({
  absWorkingDir:root, entryPoints:['src/reorder/discount-files.ts'], bundle:true, minify:true,
  platform:'browser',format:'iife',globalName:'HommioCouponWorkbook',target:'es2021',
  outfile:path.join(here,'coupon-workbook.js'), legalComments:'inline',
  alias:{exceljs:'exceljs/dist/exceljs.min.js'},plugins:[{
    name:'browser-workbook-types',setup(builder) {
      builder.onResolve({filter:/^node:crypto$/},()=>({path:'digest',namespace:'browser-sha'}));
      builder.onLoad({filter:/.*/,namespace:'browser-sha'},()=>({resolveDir:root,contents:
        "import { Sha256 } from '@aws-crypto/sha256-js'; export const createHash=()=>{const sha=new Sha256();return {update(bytes){sha.update(bytes);return this},digest(){return Array.from(sha.digestSync(),b=>b.toString(16).padStart(2,'0')).join('')}}}"}));
      builder.onLoad({filter:/discount-files\.ts$/},async({path:file})=>({loader:'ts',resolveDir:path.dirname(file),contents:
        "import { Buffer } from 'buffer/';\n"+await readFile(file,'utf8')}));
    }
  }]
});
