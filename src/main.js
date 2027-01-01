import './style.css';
import {db,importFile,openDocument} from './books.js';
import {clamp,splitText} from './text.js';
import * as voice from './voice.js';
const $=id=>document.getElementById(id);
const defaults={theme:'system',lang:'en-IN',voice:'',speed:1,pitch:1,timer:0,topMargin:0,bottomMargin:0,skipNumbers:true,offlineOnly:true};
let settings={...defaults};try{Object.assign(settings,JSON.parse(localStorage.getItem('openreader-settings')||'{}'))}catch{}
let keyboardMode=false;
let current=null,doc=null,page=0,part=0,lastStatus={},allVoices=[],autoHide=null,toastTimer=null,renderSeq=0,openSeq=0,prepareSeq=0,preparing=false,pollBusy=false,follow=true,seenNativeStamp=0,loadingBook=false,navSeq=0;
const mq=matchMedia('(prefers-color-scheme: dark)');
function theme(){document.documentElement.dataset.theme=settings.theme==='system'?(mq.matches?'dark':'light'):settings.theme}
mq.addEventListener('change',theme);theme();
const save=()=>localStorage.setItem('openreader-settings',JSON.stringify(settings));
function toast(t){$('toast').textContent=t;$('toast').hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').hidden=true,4500)}
function message(e){console.error(e);toast(e?.message||String(e))}
function controls(show=true){$('readerControls').classList.toggle('inactive',!show);$('readerControls').inert=!show;$('reveal').hidden=show;clearTimeout(autoHide);if(show)autoHide=setTimeout(()=>{if(!keyboardMode||!$('readerControls').contains(document.activeElement))controls(false)},5000)}
function syncLabels(){
  if(!doc)return;
  $('pageLabel').textContent=(page+1)+' / '+doc.total;
  $('prevPage').disabled=page===0;$('nextPage').disabled=page===doc.total-1;
  $('chapters').disabled=!doc.chapters.length;
  $('currentTitle').textContent=current.title;
  const chapter=doc.chapters.filter(c=>c.page<=page).sort((a,b)=>b.page-a.page)[0];
  $('currentChapter').textContent=chapter?.title.trim()||(doc.pdf?'PDF page':'Reading page');
}
async function persist(p=page,pt=part){if(current)await db.books.update(current.id,{page:p,part:pt,total:doc?.total||current.total,updatedAt:Date.now()})}
async function render(resetScroll=true){
  if(!doc)return;const d=doc,idx=page,seq=++renderSeq;syncLabels();
  $('pdfWrap').hidden=!d.pdf;$('textPage').hidden=!!d.pdf;
  if(resetScroll)$('pageSurface').scrollTop=0;
  try{if(d.pdf)await d.render(idx,$('pdfCanvas'),Math.min($('pageSurface').clientWidth,1000));else{const text=await d.text(idx);if(seq===renderSeq)$('textPage').textContent=text}}
  catch(e){if(seq===renderSeq)message(e)}
}
async function stopPlayback(){++prepareSeq;preparing=false;try{await voice.command('stop');await refreshStatus()}catch(e){message(e)}}
async function go(n,{manual=true}={}){
  if(!doc)return;const next=clamp(Math.round(n),0,doc.total-1);
  if(manual){const seq=++navSeq;follow=false;await stopPlayback();if(seq!==navSeq||!doc)return;part=0}
  page=next;await persist();await render();if(manual)controls();
}
async function showLibrary(){++openSeq;++navSeq;if(preparing)await stopPlayback();loadingBook=false;current=null;const d=doc;doc=null;++renderSeq;try{await d?.close()}catch{}$('reader').hidden=true;$('library').hidden=false;await listBooks()}
async function listBooks(){
  const list=await db.books.orderBy('updatedAt').reverse().toArray(),query=$('search').value.toLowerCase().trim(),el=$('books');el.replaceChildren();
  for(const b of list.filter(b=>b.title.toLowerCase().includes(query))){
    const card=document.createElement('div');card.className='book';
    const open=document.createElement('button');open.className='book-open';open.onclick=()=>loadBook(b.id);
    const badge=document.createElement('span');badge.className='format';badge.textContent=b.type.toUpperCase();
    const info=document.createElement('span');info.className='book-info';const title=document.createElement('strong');title.textContent=b.title;
    const small=document.createElement('small');small.textContent=b.total?'Page '+(b.page+1)+' of '+b.total:(b.size/1024).toFixed(0)+' KB · New';
    info.append(title,small);open.append(badge,info);
    const del=document.createElement('button');del.className='icon';del.textContent='×';del.title='Remove book';del.setAttribute('aria-label','Remove '+b.title);
    del.onclick=async()=>{if(!confirm('Remove this book from OpenReader? Your original file is unchanged.'))return;if(lastStatus.bookId===b.id)await stopPlayback();await db.transaction('rw',db.books,db.files,async()=>{await db.books.delete(b.id);await db.files.delete(b.id)});await listBooks()};
    card.append(open,del);el.append(card);
  }
  if(!el.children.length){const box=document.createElement('div');box.className='empty';box.textContent=query?'No matching books.':'Add a PDF, EPUB or TXT file to start reading.';el.append(box)}
  $('libraryStatus').textContent=voice.isNative?'Offline library':'Web reader · Screen-locked narration requires the Android app.';
}
async function loadBook(id){
  if(loadingBook)return;loadingBook=true;const seq=++openSeq;
  try{
    await refreshStatus();const b=await db.books.get(id);if(!b)throw Error('Book not found.');
    if(lastStatus.active&&lastStatus.bookId!==id)await stopPlayback();
    $('libraryStatus').textContent='Opening '+b.title+'…';
    const stored=await db.files.get(b.id);if(!stored)throw Error('Book data is missing. Import it again.');
    const d=await openDocument({...b,data:stored.data},t=>{if(seq===openSeq)$('libraryStatus').textContent=t});
    if(seq!==openSeq){await d.close();return}
    current=b;doc=d;const playing=lastStatus.active&&lastStatus.bookId===id;
    page=clamp(playing?lastStatus.page:b.page,0,d.total-1);part=playing?lastStatus.part:b.part||0;follow=true;
    $('library').hidden=true;$('reader').hidden=false;await persist();await render();controls();updatePlayback();
  }catch(e){message(e);$('libraryStatus').textContent='Unable to open book.'}finally{loadingBook=false}
}
$('importBook').onclick=()=>$('files').click();
$('files').onchange=async()=>{const files=[...$('files').files];$('files').value='';if(!files.length)return;navigator.storage?.persist?.().catch(()=>{});let last=null;for(const f of files){try{$('libraryStatus').textContent='Importing '+f.name+'…';last=await importFile(f)}catch(e){message(e)}}await listBooks();if(last&&files.length===1)await loadBook(last.id)};
$('search').oninput=listBooks;$('back').onclick=showLibrary;
$('prevPage').onclick=()=>go(page-1);$('nextPage').onclick=()=>go(page+1);
$('jump').onclick=()=>{$('pageInput').max=doc.total;$('pageInput').value=page+1;$('pageDialog').showModal()};
$('jumpForm').onsubmit=e=>{e.preventDefault();$('pageDialog').close();go(Number($('pageInput').value)-1)};
$('chapters').onclick=()=>{const list=$('chapterList');list.replaceChildren();for(const c of doc.chapters){const b=document.createElement('button');b.textContent=c.title+' · '+(c.page+1);b.onclick=()=>{$('chapterDialog').close();go(c.page)};list.append(b)}$('chapterDialog').showModal()};
$('reveal').onclick=()=>controls();
let touch=null;
$('pageSurface').addEventListener('touchstart',e=>{touch=[e.touches[0].clientX,e.touches[0].clientY]},{passive:true});
$('pageSurface').addEventListener('touchend',e=>{if(!touch)return;const dx=e.changedTouches[0].clientX-touch[0],dy=e.changedTouches[0].clientY-touch[1];touch=null;if(Math.abs(dx)>65&&Math.abs(dx)>Math.abs(dy)*1.5)go(page+(dx>0?-1:1))},{passive:true});
$('pageSurface').onclick=()=>controls($('readerControls').classList.contains('inactive'));
$('readerControls').addEventListener('pointerdown',()=>controls());
document.addEventListener('pointerdown',()=>keyboardMode=false,true);
document.addEventListener('keydown',e=>{keyboardMode=true;if(!doc||document.querySelector('dialog[open]')||['INPUT','SELECT','BUTTON'].includes(e.target.tagName))return;if(e.key==='ArrowLeft')go(page-1);if(e.key==='ArrowRight')go(page+1);if(e.key==='Escape')controls();if(e.code==='Space'){e.preventDefault();togglePlay()}});
let resizeTimer;window.addEventListener('resize',()=>{clearTimeout(resizeTimer);resizeTimer=setTimeout(()=>{if(doc?.pdf)render(false)},150)});
const selectOpts=(element,options,value)=>{element.replaceChildren();for(const [v,label] of options){const o=document.createElement('option');o.value=v;o.textContent=label;element.append(o)}if(options.some(o=>o[0]===value))element.value=value};
function languageName(l){try{return new Intl.DisplayNames(['en'],{type:'language'}).of(l)||l}catch{return l}}
function renderVoiceOptions(){
  const allowed=allVoices.filter(v=>!settings.offlineOnly||v.offline);
  const langs=[...new Set(allowed.map(v=>v.lang))].sort();
  if(!langs.includes(settings.lang)&&langs.length)settings.lang=langs.find(l=>l.startsWith('en-IN'))||langs.find(l=>l.startsWith('en'))||langs[0];
  selectOpts($('language'),langs.map(l=>[l,languageName(l)+' ('+l+')']),settings.lang);
  const options=allowed.filter(v=>v.lang===settings.lang);
  if(!options.some(v=>v.id===settings.voice))settings.voice=options[0]?.id||'';
  selectOpts($('voice'),options.map(v=>[v.id,v.name+(v.offline?' · offline':' · online')]),settings.voice);
  $('voiceHint').textContent=options.length?(voice.isNative?'Voices from your Android TTS engine. Download additional languages in Android Text-to-speech settings.':'Browser voices vary by device. Screen-locked playback is not guaranteed.'):'No matching voices. Install voice data in device settings, or change the offline filter.';
}
async function openSettings(){
  $('theme').value=settings.theme;$('speed').value=settings.speed;$('pitch').value=settings.pitch;$('timer').value=settings.timer;$('topMargin').value=settings.topMargin;$('bottomMargin').value=settings.bottomMargin;$('skipNumbers').checked=settings.skipNumbers;$('offlineOnly').checked=settings.offlineOnly;
  $('speedValue').value=settings.speed.toFixed(2)+'×';$('pitchValue').value=settings.pitch.toFixed(2);
  $('settings').showModal();try{allVoices=await voice.voices();renderVoiceOptions()}catch(e){message(e)}
}
$('librarySettings').onclick=openSettings;$('readerSettings').onclick=openSettings;$('voiceShortcut').onclick=openSettings;
for(const button of document.querySelectorAll('[data-close]'))button.onclick=()=>$(button.dataset.close).close();
$('theme').onchange=e=>{settings.theme=e.target.value;theme();save()};
$('language').onchange=e=>{settings.lang=e.target.value;renderVoiceOptions();save()};
$('voice').onchange=e=>{settings.voice=e.target.value;save()};
$('offlineOnly').onchange=e=>{settings.offlineOnly=e.target.checked;renderVoiceOptions();save()};
$('speed').oninput=e=>{settings.speed=+e.target.value;$('speedValue').value=settings.speed.toFixed(2)+'×';save()};
$('pitch').oninput=e=>{settings.pitch=+e.target.value;$('pitchValue').value=settings.pitch.toFixed(2);save()};
for(const k of ['timer','topMargin','bottomMargin'])$(k).onchange=e=>{settings[k]=clamp(+e.target.value,0,k==='timer'?60:35);e.target.value=settings[k];save();if(k==='timer'&&lastStatus.active&&voice.isNative)toast('Sleep timer changes apply next time narration starts.')};
$('skipNumbers').onchange=e=>{settings.skipNumbers=e.target.checked;save()};
$('saveSettings').onclick=()=>{save();$('settings').close();if(lastStatus.active)toast('Voice and narration settings apply on next start. Stop and play to apply.');if(doc)controls()};
$('voiceTest').onclick=async()=>{try{await voice.testVoice({...settings});save()}catch(e){message(e)}};
async function togglePlay(){
  if(!doc)return;
  if(preparing){await stopPlayback();return}
  try{
    await refreshStatus();
    if(lastStatus.active&&lastStatus.bookId===current.id){await voice.command(lastStatus.playing?'pause':'resume');await refreshStatus();controls();return}
    allVoices=await voice.voices();renderVoiceOptions();save();if(!settings.voice){await openSettings();return}
    preparing=true;const seq=++prepareSeq,d=doc,b=current,startPage=page,startPart=part;follow=true;updatePlayback();
    const chunks=[];
    const opts={top:settings.topMargin,bottom:settings.bottomMargin,skipNumbers:settings.skipNumbers};
    for(let p=startPage;p<d.total;p++){
      if(seq!==prepareSeq||d!==doc)return;
      const text=await d.text(p,opts);
      const parts=splitText(text,350);
      let begin=p===startPage?Math.min(startPart,Math.max(0,parts.length-1)):0;
      for(let j=begin;j<parts.length;j++)chunks.push({text:parts[j],page:p,part:j});
      if(p%5===0||p===d.total-1){$('playStatus').textContent='Preparing '+(p+1)+' / '+d.total;await new Promise(r=>setTimeout(r,0))}
    }
    if(seq!==prepareSeq)return;
    if(!chunks.length)throw Error('No selectable text found. Scanned PDFs need OCR.');
    await voice.start({bookId:b.id,title:b.title,chunks,voice:settings.voice,lang:settings.lang,speed:settings.speed,pitch:settings.pitch,timer:settings.timer,offlineOnly:settings.offlineOnly});
    if(seq!==prepareSeq){await voice.command('stop');return}
    preparing=false;await refreshStatus();controls();
  }catch(e){preparing=false;message(e);updatePlayback()}
}
$('play').onclick=togglePlay;$('stop').onclick=stopPlayback;
$('previousPart').onclick=async()=>{try{await voice.command('prev');await refreshStatus()}catch(e){message(e)}};
$('nextPart').onclick=async()=>{try{await voice.command('next');await refreshStatus()}catch(e){message(e)}};
function updatePlayback(){
  const active=!!lastStatus.active&&lastStatus.bookId===current?.id;
  $('play').textContent=preparing?'×':active&&lastStatus.playing?'Ⅱ':'▶';
  $('play').setAttribute('aria-label',preparing?'Cancel preparation':active&&lastStatus.playing?'Pause narration':'Play narration');
  $('stop').disabled=!preparing&&!active;$('previousPart').disabled=!active;$('nextPart').disabled=!active;
  $('playStatus').textContent=preparing?'Preparing…':active?(lastStatus.preparing?'Buffering…':lastStatus.playing?'Reading · '+(lastStatus.page+1):'Paused'):lastStatus.error&&lastStatus.bookId===current?.id?'Playback error':lastStatus.ended&&lastStatus.bookId===current?.id?'Finished':'Ready';
}
async function refreshStatus(){
  if(pollBusy)return;pollBusy=true;
  try{
    const status=await voice.status();const prev=lastStatus;lastStatus=status||{};
    if(lastStatus.error&&lastStatus.error!==prev.error)toast(lastStatus.error);
    if(lastStatus.bookId&&Number.isFinite(lastStatus.page)&&lastStatus.updatedAt>seenNativeStamp){
      seenNativeStamp=lastStatus.updatedAt;
      const b=await db.books.get(lastStatus.bookId);
      if(b&&lastStatus.updatedAt>=b.updatedAt){
        await db.books.update(b.id,{page:lastStatus.page,part:lastStatus.part||0,updatedAt:lastStatus.updatedAt});
      }
      if(doc&&current?.id===lastStatus.bookId&&follow&&(lastStatus.active||prev.active)){
        part=lastStatus.part||0;
        if(page!==lastStatus.page){page=clamp(lastStatus.page,0,doc.total-1);await render()}
      }
    }
    if(!preparing)updatePlayback();
  }catch(e){console.warn('Playback status',e)}finally{pollBusy=false}
}
document.addEventListener('visibilitychange',()=>{if(!document.hidden)refreshStatus()});
setInterval(refreshStatus,900);
if(!voice.isNative&&'serviceWorker'in navigator&&import.meta.env.PROD)window.addEventListener('load',()=>navigator.serviceWorker.register('./sw.js').catch(e=>console.warn(e)));
await refreshStatus();await listBooks();
