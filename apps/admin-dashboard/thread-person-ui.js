import { bindPortraitPreview, hidePortraitPreview, setPortraitPreviewSource, useThumbnailFallback } from "./portrait-preview.js";
import { countryFlag } from "./thread-label-cache.js";
import { currentThreadPlace, locationParts, threadLocationText } from "./thread-observatory-model.mjs";

export { currentThreadPlace, threadLocationText };

const portraitCache=new Map();

export {hidePortraitPreview as hideThreadPortraitPreview};

export function threadInitials(value){
  const parts=String(value??"").trim().split(/\s+/u).filter(Boolean);
  if(parts.length===0)return "·";
  if(parts.length===1)return parts[0].slice(0,1).toLocaleUpperCase();
  return (parts[0].slice(0,1)+parts.at(-1).slice(0,1)).toLocaleUpperCase();
}

function preferredThreadPortrait(identity){
  const assets=Array.isArray(identity?.assets)?identity.assets:[];
  const thumbnail=assets.find((entry)=>entry?.role==="portrait_thumbnail"&&entry?.url)??null;
  const original=assets.find((entry)=>entry?.role==="canonical_portrait"&&entry?.url)
    ??assets.find((entry)=>entry?.role==="official_id_photo"&&entry?.url)
    ??assets.find((entry)=>entry?.url&&entry?.role!=="portrait_thumbnail"
      &&String(entry.mediaType??"").startsWith("image/"))??null;
  return {
    url:thumbnail?.url??original?.url??null,
    fallbackUrl:thumbnail?original?.url??null:null,
    isThumbnail:thumbnail!==null,
  };
}

export function preferredThreadPortraitUrl(identity){
  return preferredThreadPortrait(identity).url;
}

export function threadLocationTooltip(location,fallback=null){
  const parts=locationParts(location??fallback);
  return [parts.city,parts.country].filter(Boolean).join("/")||parts.displayName||"Unknown location";
}

export function threadLocationFlag(location,fallback=null){
  const parts=locationParts(location??fallback);
  return countryFlag(parts.countryCode);
}

export function createThreadLocation(location,{fallback=null,className="",showText=true,suffix=null}={}){
  const parts=locationParts(location??fallback);
  const wrap=document.createElement("span");
  wrap.className=["thread-location",className].filter(Boolean).join(" ");
  const tooltip=[parts.city,parts.country].filter(Boolean).join("/")||parts.displayName||"Unknown location";
  wrap.title=tooltip;

  if(parts.country||parts.countryCode){
    const flag=document.createElement("span");
    flag.className="thread-location-flag";
    flag.textContent=countryFlag(parts.countryCode)||"⚑";
    flag.setAttribute("aria-hidden","true");
    wrap.append(flag);
  }
  if(showText){
    const text=document.createElement("span");
    text.className="thread-location-text";
    text.textContent=parts.displayName??"—";
    wrap.append(text);
  }
  if(suffix!==null&&suffix!==undefined){
    const tail=document.createElement("span");
    tail.className="thread-location-suffix";
    tail.textContent=String(suffix);
    wrap.append(tail);
  }
  return wrap;
}

async function resolveThreadPortrait(threadId){
  if(portraitCache.has(threadId))return portraitCache.get(threadId);
  const pending=(async()=>{
    try{
      const response=await fetch("/api/threads/"+encodeURIComponent(threadId)+"/identity",{
        headers:{Accept:"application/json"},
        cache:"no-store",
      });
      if(!response.ok)return {url:null,fallbackUrl:null,isThumbnail:false,name:null};
      const payload=await response.json();
      const identity=payload?.identity;
      return {...preferredThreadPortrait(identity),
        name:clean(identity?.displayName)??clean(identity?.world?.thread?.identity?.name)};
    }catch{
      return {url:null,fallbackUrl:null,isThumbnail:false,name:null};
    }
  })();
  portraitCache.set(threadId,pending);
  const result=await pending;
  if(result.url===null&&portraitCache.get(threadId)===pending)portraitCache.delete(threadId);
  return result;
}

function applyPortrait(face,url,name,{fallbackUrl=null,isThumbnail=false}={}){
  face.replaceChildren();
  face.dataset.portraitUrl=url??"";
  setPortraitPreviewSource(face,{url,name,fallbackUrl,isThumbnail});
  delete face.dataset.lightboxSrc;
  delete face.dataset.lightboxAlt;
  if(!url){
    face.textContent=threadInitials(name);
    return;
  }
  const image=document.createElement("img");
  image.alt=(name??"Thread")+" portrait";
  image.loading="lazy";
  face.dataset.lightboxSrc=fallbackUrl??url;
  face.dataset.lightboxAlt=image.alt;
  face.append(image);
  if(isThumbnail)useThumbnailFallback(image,{
    threadId:face.dataset.threadId||null,thumbnailUrl:url,fallbackUrl,
    context:"thread_list",
    onFallback:()=>setPortraitPreviewSource(face,{url:fallbackUrl,name}),
  });
  let errors=0;
  image.addEventListener("error",()=>{
    errors+=1;
    if(isThumbnail&&fallbackUrl&&errors===1)return;
    hidePortraitPreview();
    applyPortrait(face,null,name);
  });
  image.src=url;
}

async function hydrateThreadPortrait(face){
  const threadId=face?.dataset?.threadId;
  if(!threadId||!face.isConnected)return;
  const portrait=await resolveThreadPortrait(threadId);
  if(!face.isConnected||face.dataset.threadId!==threadId)return;
  const name=face.dataset.threadName||portrait.name||null;
  if(name&&!face.dataset.threadName){
    face.dataset.threadName=name;
    face.title="Open "+name+" in Thread Observatory";
    const label=face.parentElement?.querySelector(".thread-person-name[data-resolve-name]");
    if(label?.dataset.threadId===threadId){
      label.textContent=name;
      label.title="Open "+name+" in Thread Observatory";
      delete label.dataset.resolveName;
    }
  }
  applyPortrait(face,portrait.url,name,portrait);
}

const portraitObserver=typeof IntersectionObserver==="function"
  ?new IntersectionObserver((entries)=>{
      for(const entry of entries){
        if(!entry.isIntersecting)continue;
        portraitObserver.unobserve(entry.target);
        void hydrateThreadPortrait(entry.target);
      }
    },{rootMargin:"160px 0px"})
  :null;

export function forgetThreadPortrait(threadId){
  portraitCache.delete(threadId);
}

export async function threadPortraitUrl(threadId){
  return (await resolveThreadPortrait(threadId)).url;
}

export async function refreshThreadPortraitUrl(threadId){
  forgetThreadPortrait(threadId);
  return (await resolveThreadPortrait(threadId)).url;
}

export function createThreadPortrait({threadId,name=null,url=null,className="",link=true}={}){
  const tag=link?"button":"span";
  const face=document.createElement(tag);
  if(link)face.type="button";
  face.className=["thread-person-face",link?"thread-link":"",className].filter(Boolean).join(" ");
  face.dataset.threadId=threadId??"";
  face.dataset.threadName=name??"";
  face.title=link
    ?"Open "+(name??threadId??"Thread")+" in Thread Observatory"
    :(name??threadId??"Thread")+" portrait";
  bindPortraitPreview(face,{url,name});
  applyPortrait(face,url,name);
  if(!url&&threadId){
    if(portraitObserver)portraitObserver.observe(face);
    else void hydrateThreadPortrait(face);
  }
  return face;
}

export function createThreadIdentityViewer({threadId,name=null,url=null,compact=false,className="",title=null}={}){
  const wrapper=document.createElement("div");
  wrapper.className=["thread-person-viewer",compact?"compact":"",className].filter(Boolean).join(" ");
  if(title)wrapper.title=title;

  const copy=document.createElement("div");
  copy.className="thread-person-copy";
  const nameButton=document.createElement("button");
  nameButton.type="button";
  nameButton.className="thread-person-name thread-link";
  nameButton.dataset.threadId=threadId;
  nameButton.textContent=name??"Thread";
  if(!name&&threadId)nameButton.dataset.resolveName="";
  nameButton.title="Open "+(name??threadId??"Thread")+" in Thread Observatory";
  const id=document.createElement("small");
  id.className="mono";
  id.textContent=threadId??"—";
  id.title=threadId??"Thread ID unavailable";
  copy.append(nameButton,id);

  wrapper.append(createThreadPortrait({threadId,name,url,link:true}),copy);
  return wrapper;
}

if(typeof window!=="undefined"){
  window.addEventListener("scroll",hidePortraitPreview,true);
  window.addEventListener("resize",hidePortraitPreview);
}
