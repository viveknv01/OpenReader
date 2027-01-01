import * as pdfjs from 'pdfjs-dist';
import pdfWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import ePub from 'epubjs';
import Dexie from 'dexie';
import {normalize,logicalPages,pdfLines} from './text.js';
pdfjs.GlobalWorkerOptions.workerSrc=pdfWorker;
export const db=new Dexie('OpenReader');
db.version(1).stores({books:'id,title,updatedAt',files:'id'});
const root=new URL('./',document.baseURI).href;
export function fmt(name){return name.split('.').pop().toLowerCase()}
export async function importFile(file){
  const type=fmt(file.name);if(!['pdf','epub','txt'].includes(type))throw Error('Choose a PDF, EPUB or TXT file.');
  const id=crypto.randomUUID(), now=Date.now();
  let data=await file.arrayBuffer();
  const record={id,title:file.name.replace(/\.[^.]+$/,''),type,size:file.size,page:0,part:0,total:0,updatedAt:now};
  await db.transaction('rw',db.books,db.files,async()=>{await db.books.add(record);await db.files.add({id,data})});return record;
}
async function pdfChapters(pdf){
  const list=[];
  async function scan(nodes,depth=0){
    for(const n of nodes||[]){try{const dest=typeof n.dest==='string'?await pdf.getDestination(n.dest):n.dest;
      if(dest?.length){const p=typeof dest[0]==='number'?dest[0]:await pdf.getPageIndex(dest[0]);if(p>=0&&p<pdf.numPages)list.push({title:'  '.repeat(depth)+n.title,page:p});}
    }catch{} await scan(n.items,depth+1);}
  }
  await scan(await pdf.getOutline());return list;
}
const textFromElement=(element)=>{
  const clone=element.cloneNode(true);
  clone.querySelectorAll('script,style,nav,iframe,object,svg').forEach(x=>x.remove());
  clone.querySelectorAll('br,p,div,h1,h2,h3,h4,h5,h6,li,blockquote,section,pre,td').forEach(x=>{x.appendChild(clone.ownerDocument.createTextNode('\n'))});
  return normalize(clone.textContent);
};
export async function openDocument(record,onProgress=()=>{}){
  if(record.type==='pdf'){
    const pdf=await pdfjs.getDocument({data:new Uint8Array(record.data.slice(0)),cMapUrl:root+'pdf-assets/cmaps/',cMapPacked:true,standardFontDataUrl:root+'pdf-assets/standard_fonts/',isEvalSupported:false}).promise;
    const chapters=await pdfChapters(pdf).catch(()=>[]);
    let task=null;
    return {total:pdf.numPages,chapters,pdf:true,
      async text(i,opts){const page=await pdf.getPage(i+1);return pdfLines((await page.getTextContent()).items,page.getViewport({scale:1}),opts)},
      async render(i,canvas,width){if(task){task.cancel();try{await task.promise}catch{}}
        const page=await pdf.getPage(i+1),unit=page.getViewport({scale:1});
        const cssScale=Math.max(.1,width/unit.width),dpr=Math.min(devicePixelRatio||1,2.5);
        const viewport=page.getViewport({scale:cssScale*dpr});
        canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);canvas.style.width=Math.round(unit.width*cssScale)+'px';
        task=page.render({canvasContext:canvas.getContext('2d'),viewport});try{await task.promise}catch(e){if(e.name!=='RenderingCancelledException')throw e}
      },
      close(){task?.cancel();return pdf.destroy()}
    }
  }
  if(record.type==='txt'){
    const pages=logicalPages(normalize(new TextDecoder().decode(record.data)));
    if(!pages.length)throw Error('This text file is empty.');
    return {total:pages.length,chapters:[],text:async i=>pages[i],close(){}};
  }
  const book=ePub(record.data.slice(0),{openAs:'binary'});
  try{
    await book.ready;
    const pages=[], starts=new Map(), chapters=[];
    for(const [i,section] of book.spine.spineItems.entries()){
      if(section.linear==='no')continue;
      onProgress('Opening chapter '+(i+1)+' of '+book.spine.spineItems.length+'…');
      const el=await section.load(book.load.bind(book));
      const body=el.querySelector('body')||el;
      const content=textFromElement(body);
      const segment=logicalPages(content);
      if(segment.length){
        const start=pages.length;
        starts.set(section.index,start);
        const path=section.href.split('#')[0];
        starts.set(path,start);
        const heading=body.querySelector('h1,h2,h3')?.textContent?.trim();
        chapters.push({title:heading||'Chapter '+(i+1),page:start});
        pages.push(...segment);
      }
      section.unload();
    }
    if(!pages.length)throw Error('No readable text found in this EPUB.');
    const toc=[];
    function visit(nodes,depth=0){for(const item of nodes||[]){
      const href=item.href?.split('#')[0]||'';
      let section=book.spine.get(href);
      const p=starts.get(section?.index)??starts.get(href);
      if(p!==undefined)toc.push({title:'  '.repeat(depth)+item.label.trim(),page:p});
      visit(item.subitems,depth+1);
    }}
    visit(book.navigation?.toc);
    return {total:pages.length,chapters:toc.length?toc:chapters,text:async i=>pages[i],close(){book.destroy()}};
  }catch(e){book.destroy();throw e}
}
