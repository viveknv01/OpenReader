export function clamp(n,low,high){return Math.max(low,Math.min(high,Number.isFinite(+n)?+n:low))}
export function normalize(text){return String(text||'').replace(/\r\n?/g,'\n').replace(/[\u00a0\t]+/g,' ').replace(/ +\n/g,'\n').replace(/\n{3,}/g,'\n\n').trim()}
export function splitText(text, max=350){
  text=normalize(text); if(!text)return [];
  // Ensure no characters disappear: segment by boundary while preserving all words.
  const result=[]; let rest=text;
  while(rest.length>max){let window=rest.slice(0,max+1), cut=-1;
    for(const m of window.matchAll(/[.!?।](?=\s)|\n/g))if(m.index>=max*.35)cut=m.index+1;
    if(cut<0) {cut=window.lastIndexOf(' '); if(cut<max*.35)cut=max;}
    if(cut>0&&/[\uD800-\uDBFF]/.test(rest[cut-1]))cut--;
    result.push(rest.slice(0,cut).trim());rest=rest.slice(cut).trimStart();
  }
  if(rest.trim())result.push(rest.trim());return result.filter(Boolean)
}
export function pdfLines(items,viewport,opts={}){
  const rows=[];
  for(const item of items){
    if(typeof item.str!=='string'||!item.str.trim()||!item.transform)continue;
    const [x,y]=viewport.convertToViewportPoint(item.transform[4],item.transform[5]);
    if(y<viewport.height*(opts.top||0)/100 || y>viewport.height*(1-(opts.bottom||0)/100))continue;
    const height=Math.max(3,Math.abs(item.height||item.transform[3]||10));
    const last=rows.at(-1);
    if(last&&Math.abs(last.y-y)<Math.max(2,height*.35)&&!last.end&&x>=last.x-height){last.parts.push(item.str);last.x=x;last.end=item.hasEOL;}
    else rows.push({y,x,parts:[item.str],end:item.hasEOL})
  }
  return normalize(rows.map(r=>r.parts.join(' ')).filter(s=>!(opts.skipNumbers&&/^\s*(?:\d+|[ivxlcdm]{1,5})\s*$/i.test(s))).join('\n'));
}
export function logicalPages(text,cap=1800){return splitText(text,cap)}
