'use strict';
(() => {
  const {el, action, button, sheet, close, chat, toast, formatted, link, icon, safe}=ui;
  const number=new Intl.NumberFormat('ru-RU',{notation:'compact',maximumFractionDigits:1});
  const date=new Intl.DateTimeFormat('ru-RU',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});
  const source={'@type':'messageSourceNewsfeed'};
  const ref=m=>({chat_id:m.chat_id,message_id:m.id});
  const id=m=>m.chat_id+':'+m.id;
  const full=m=>({'@type':'messageFullId',...ref(m)});
  const visible=new Map(), byId=new Map(), observed=new WeakMap();
  const fileWaiters=new Map(), downloadTasks=new Map(), fileCancels=new Map();
  let lastAction=performance.now();
  for(const name of ['keydown','scroll','pointerdown']) addEventListener(name,()=>lastAction=performance.now(),{passive:true});
  addEventListener('blood-file',e=>{
    const file=e.detail, waiters=fileWaiters.get(file?.id);
    if(waiters)for(const notify of [...waiters])notify(file);
  });
  function filePath(file){return file?.local?.is_downloading_completed&&file.local.path?file.local.path:null;}
  function percent(file){
    const size=file?.size||0, got=file?.local?.downloaded_size||file?.local?.downloaded_prefix_size||0;
    return size>0?Math.max(0,Math.min(100,Math.round(got*100/size))):null;
  }
  async function ensureLocal(file,onProgress){
    if(!file?.id)throw Error('Файл недоступен');
    let path=filePath(file);if(path)return path;
    onProgress?.(file);
    if(!downloadTasks.has(file.id)){
      downloadTasks.set(file.id,td('downloadFile',{file_id:file.id,priority:12,offset:0,limit:0,synchronous:false})
        .finally(()=>downloadTasks.delete(file.id)));
    }
    const response=await downloadTasks.get(file.id);
    path=filePath(response);if(path)return path;
    onProgress?.(response);
    return new Promise((resolve,reject)=>{
      let waiters=fileWaiters.get(file.id);
      if(!waiters){waiters=new Set();fileWaiters.set(file.id,waiters);}
      const cleanup=()=>{waiters.delete(done);if(!waiters.size)fileWaiters.delete(file.id);fileCancels.delete(done);clearInterval(poll);clearTimeout(timeout);};
      const done=update=>{const found=filePath(update);if(found){cleanup();resolve(found);}else onProgress?.(update);};
      waiters.add(done);
      // clear() must be able to stop the poll/timeout, not just drop the Map.
      fileCancels.set(done,()=>{cleanup();reject(Error('Загрузка отменена'));});
      const poll=setInterval(async()=>{try{const update=await td('getFile',{file_id:file.id});done(update);}catch{/* transient poll */}},1200);
      const timeout=setTimeout(()=>{cleanup();reject(Error('Не удалось загрузить файл'));},180000);
    });
  }
  async function fileUrl(file,onProgress){
    return 'https://media.bloodscroll.local/'+encodeURIComponent(await ensureLocal(file,onProgress));
  }
  function viewed(card){
    if(!card.node.isConnected||document.hidden)return;
    const [m]=card.messages;if(!m)return;
    td('viewMessages',{chat_id:m.chat_id,message_ids:card.messages.map(x=>x.id),source,force_read:false}).catch(()=>{});
    if(!card.recommended)app.markRead(m);
  }
  function finishView(node){
    const visit=visible.get(node);if(!visit)return;
    visible.delete(node);clearTimeout(visit.timer);
    const {card,started,height,seen}=visit;
    const ms=Math.round(performance.now()-started);
    if(ms<300||!card.messages.length)return;
    const active=Math.round(Math.min(ms,Math.max(0,lastAction+15000-started)));
    td('sendMessageViewMetrics',{...ref(card.messages[0]),time_in_view_ms:ms,active_time_in_view_ms:active,
      height_to_viewport_ratio_per_mille:Math.round(height*1000/innerHeight),seen_range_ratio_per_mille:Math.min(1000,Math.round(seen*1000/height)),
      source,recommendation:card.rec}).catch(()=>{});
  }
  const observer=new IntersectionObserver(entries=>{
    for(const entry of entries){
      const node=entry.target,card=observed.get(node);if(!card||!node.isConnected)continue;
      if(!entry.isIntersecting||document.hidden){finishView(node);continue;}
      if(!visible.has(node)){
        visible.set(node,{card,started:performance.now(),height:Math.max(1,entry.boundingClientRect.height),seen:0,timer:setTimeout(()=>viewed(card),600)});
        if(card.recommended&&app.options.recommended_newsfeed_translation_language_code&&!card.autoTried){
          card.autoTried=true;translate(card,true).catch(()=>{});
        }
      }
      const item=visible.get(node);item.seen=Math.max(item.seen,entry.intersectionRect.height);
    }
  },{rootMargin:'-96px 0px 0px',threshold:[0,.25,.5,.75,1]});
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden)for(const node of visible.keys())finishView(node);
    else for(const node of document.querySelectorAll('.post')){observer.unobserve(node);observer.observe(node);}
  });
  function event(card,kind,fields={}){
    if(!card.messages.length)return;
    td('sendNewsfeedEvent',{...ref(card.messages[0]),source,recommendation:card.rec,action:{'@type':'newsfeedAction'+kind,...fields},duration_ms:0}).catch(()=>{});
  }
  const lazy=new IntersectionObserver(entries=>{
    for(const entry of entries)if(entry.isIntersecting){lazy.unobserve(entry.target);entry.target.loadMedia?.();}
  },{rootMargin:'400px'});
  // A GIF can finish downloading behind the viewer or outside the viewport.
  const animations=new IntersectionObserver(entries=>{
    for(const entry of entries){
      const gif=entry.target;
      if(entry.isIntersecting&&gif.isConnected&&!viewer.active&&!document.hidden)gif.play().catch(()=>{});
      else gif.pause();
    }
  });
  function thumbFile(item){
    if(!item)return null;
    const thumb=item.thumbnail;
    if(thumb?.file)return thumb.file;
    if(thumb?.photo?.sizes?.length)return thumb.photo.sizes.at(-1).photo;
    if(item.album_cover?.thumbnail?.file)return item.album_cover.thumbnail.file;
    if(item.album_cover?.sizes?.length)return item.album_cover.sizes.at(-1).photo;
    return null;
  }
  function miniUrl(item){
    const mini=item?.minithumbnail;
    return mini?.data?`data:image/jpeg;base64,${mini.data}`:null;
  }
  function formatDuration(seconds){
    if(!seconds&&seconds!==0)return '';
    const total=Math.max(0,Math.round(seconds));
    return Math.floor(total/60)+':'+String(total%60).padStart(2,'0');
  }
  function formatSize(bytes){
    if(!bytes)return '';
    return bytes>=1048576?(bytes/1048576).toFixed(1)+' МБ':Math.max(1,Math.round(bytes/1024))+' КБ';
  }
  function registerMedia(node,card,kind,file,preview,caption){
    const type={photo:'Photo',video:'Video',gif:'Animation',note:'VideoNote'}[kind];
    return viewer.register(node,{
      card,kind,preview,caption,
      load:notify=>fileUrl(file,update=>notify(percent(update))),
      opened:()=>event(card,'OpenMedia',{file_type:{'@type':'fileType'+type}})
    });
  }
  function photo(container,target,big,card,caption,animated=false){
    const img=el('img');img.alt=animated?'GIF':'Фото';img.decoding='async';img.tabIndex=0;
    img.setAttribute('role','button');img.setAttribute('aria-label',animated?'Открыть GIF':'Открыть фото');
    if(target.width&&target.height)img.style.aspectRatio=`${target.width}/${target.height}`;
    img.loadMedia=async()=>{
      try{img.src=await fileUrl(target.photo);}
      catch{img.alt=animated?'GIF недоступен':'Фото недоступно';}
    };
    img.onerror=()=>{
      if(!img.src)return;
      const retry=button('Повторить загрузку',()=>{retry.remove();img.loadMedia();});
      img.replaceWith(retry);
    };
    img.onclick=registerMedia(img,card,'photo',big||target.photo,()=>img.currentSrc||img.src,caption);
    img.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();img.click();}};
    container.append(img);lazy.observe(img);
  }
  async function loadAvatar(avatar,photoInfo){
    const files=[photoInfo?.small,photoInfo?.big].filter(Boolean).filter((file,index,all)=>all.findIndex(other=>other.id===file.id)===index);
    for(const file of files){
      try{
        const url=await fileUrl(file);
        const img=el('img');img.alt='';img.decoding='async';
        await new Promise((resolve,reject)=>{img.onload=resolve;img.onerror=reject;img.src=url;});
        if(!avatar.isConnected)return;
        avatar.replaceChildren(img);return;
      }catch{/* try the larger photo, otherwise keep initials */}
    }
  }
  function videoPlayer(card,item,file,kind,gallery,caption){
    const wrap=el('div','media-player '+kind);
    if(kind!=='note'&&item.width&&item.height)wrap.style.aspectRatio=`${item.width}/${item.height}`;
    const poster=el('div','media-poster');
    const mini=miniUrl(item);if(mini){const bg=el('img','media-mini');bg.alt='';bg.src=mini;poster.append(bg);}
    const thumb=thumbFile(item);
    if(thumb){
      const img=el('img','media-thumb');img.alt='';
      img.loadMedia=async()=>{try{img.src=await fileUrl(thumb);}catch{img.remove();}};
      poster.append(img);lazy.observe(img);
    }
    const overlay=el('div','media-overlay');
    const play=button('',()=>start(),'media-play');play.prepend(icon('play'));play.setAttribute('aria-label',kind==='gif'?'Включить GIF':'Воспроизвести видео');
    const badge=el('span','media-badge',kind==='gif'?'GIF':formatDuration(item.duration));
    const meta=el('span','media-meta',[formatDuration(item.duration),formatSize(file.size)].filter(Boolean).join(' · '));
    const open=registerMedia(wrap,card,kind,file,()=>poster.querySelector('.media-thumb')?.src||mini,caption);
    const expand=action('expand','Открыть в просмотрщике',open,'media-expand');
    poster.onclick=open;
    overlay.append(play,badge,meta);wrap.append(poster,overlay,expand);gallery.append(wrap);
    let started=false,loading=false;
    async function start(){
      if(started||loading)return;loading=true;play.classList.add('loading');meta.textContent='Загрузка…';
      try{
        const path=await ensureLocal(file,update=>{const p=percent(update);meta.textContent=p==null?'Загрузка…':`Загрузка ${p}%`;});
        const url='https://media.bloodscroll.local/'+encodeURIComponent(path);
        if(!wrap.isConnected)return;
        const video=el('video');video.controls=kind!=='gif';video.playsInline=true;video.preload='auto';video.src=url;
        video.setAttribute('controlslist','nofullscreen');
        if(kind==='gif'){video.loop=true;video.muted=true;video.onclick=open;}
        video.onerror=()=>{
          animations.unobserve(video);started=false;loading=false;play.classList.remove('loading');wrap.classList.remove('playing');
          wrap.replaceChildren(poster,overlay,expand);meta.textContent='Не удалось воспроизвести файл';
        };
        lazy.unobserve(wrap);wrap.classList.add('playing');wrap.replaceChildren(video,expand);
        started=true;
        event(card,'OpenMedia',{file_type:{'@type':'fileType'+(kind==='gif'?'Animation':kind==='note'?'VideoNote':'Video')}});
        if(kind==='gif')animations.observe(video);
        else if(!viewer.active)video.play().catch(()=>{});
        if(kind!=='gif')video.ondblclick=e=>{e.preventDefault();open();};
      }catch(error){loading=false;play.classList.remove('loading');meta.textContent='Не удалось загрузить';toast(error.message);}
    }
    if(kind==='gif'){wrap.loadMedia=()=>{if(!started&&!loading)start();};lazy.observe(wrap);}
  }
  function audioPlayer(card,item,file,kind,gallery){
    const wrap=el('div','media-audio');
    const title=item.title||item.performer||(kind==='voice'?'Голосовое сообщение':'Аудио');
    const info=el('div','audio-info');info.append(el('strong','',title),el('small','',[formatDuration(item.duration),formatSize(file.size)].filter(Boolean).join(' · ')));
    const play=action('play','Воспроизвести',async()=>{
      play.disabled=true;play.setAttribute('aria-label','Загрузка');
      try{
        const url=await fileUrl(file,update=>{const p=percent(update);play.title=p==null?'Загрузка…':`Загрузка ${p}%`;});
        const audio=el('audio');audio.controls=true;audio.autoplay=true;audio.src=url;
        audio.onerror=()=>toast('Не удалось воспроизвести аудио');
        wrap.replaceChildren(audio);event(card,'OpenMedia',{file_type:{'@type':'fileType'+(kind==='voice'?'VoiceNote':'Audio')}});
      }finally{play.disabled=false;}
    },'audio-play');
    wrap.append(play,info);gallery.append(wrap);
  }
  function media(card,m,gallery){
    const c=m.content;if(!c||c.is_secret)return;
    if(c.has_spoiler){
      const reveal=button('Показать медиа',()=>{reveal.remove();media(card,{...m,content:{...c,has_spoiler:false}},gallery);});
      gallery.append(reveal);return;
    }
    const sizes=c.photo?.sizes||c.link_preview?.type?.photo?.sizes,caption=c.caption?.text||c.text?.text;
    if(sizes?.length){
      const target=sizes.find(size=>size.width>=780)||sizes.at(-1);
      photo(gallery,target,sizes.at(-1).photo,card,caption);return;
    }
    const gif=c.animation||c.document;
    if(gif?.mime_type==='image/gif'&&(gif.animation||gif.document)){
      const file=gif.animation||gif.document;
      photo(gallery,{photo:file,width:gif.width,height:gif.height},file,card,caption,true);return;
    }
    if(c.animation?.animation){videoPlayer(card,c.animation,c.animation.animation,'gif',gallery,caption);return;}
    if(c.video?.video){videoPlayer(card,c.video,c.video.video,'video',gallery,caption);return;}
    if(c.video_note?.video){videoPlayer(card,c.video_note,c.video_note.video,'note',gallery,caption);return;}
    if(c.document?.document&&/^video\//i.test(c.document.mime_type||'')){videoPlayer(card,c.document,c.document.document,'video',gallery,caption);return;}
    if(c.audio?.audio){audioPlayer(card,c.audio,c.audio.audio,'audio',gallery);return;}
    if(c.voice_note?.voice){audioPlayer(card,c.voice_note,c.voice_note.voice,'voice',gallery);return;}
    if(c.document&&/\.(attheme|tdesktop-theme|tdesktop-palette)$/i.test(c.document.file_name||'')){
      gallery.append(button('Применить тему '+c.document.file_name,async()=>{await settingsUI.themeDocument(c.document);toast('Тема применена');}));
    }else if(c.document||(!c.text&&!c.caption&&!c.poll&&!c.message?.blocks)){
      gallery.append(button(c.document?.file_name||'Открыть вложение в Telegram',()=>original(card)));
    }
  }
  function poll(m){
    const p=m.content.poll,node=el('div'),selected=new Set();node.append(formatted(p.question));
    const save=button('Проголосовать',async()=>{
      if(!selected.size)return;
      await td('setPollAnswer',{...ref(m),option_ids:[...selected]});toast('Голос отправлен');
    },'pill');
    for(const i of p.option_order?.length?p.option_order:p.options.keys()){
      const option=p.options[i];if(!option)continue;
      const check=el('input');check.type=p.allows_multiple_answers?'checkbox':'radio';check.name='poll'+id(m);
      if(option.is_chosen){check.checked=true;selected.add(i);}
      check.disabled=p.is_closed||(!p.allows_revoting&&p.options.some(o=>o.is_chosen));
      check.onchange=()=>{if(!p.allows_multiple_answers)selected.clear();if(check.checked)selected.add(i);else selected.delete(i);};
      const label=el('label','row');label.append(check,formatted(option.text));if(p.can_see_results)label.append(option.vote_percentage+'%');node.append(label);
    }
    if(!p.is_closed)node.append(save);return node;
  }
  function article(card,doc){return articleView(doc,(content,gallery)=>media(card,{content},gallery),()=>original(card));}
  async function instant(card,preview){
    const box=sheet(preview.site_name||'Быстрый просмотр');box.parentElement.classList.add('reader');
    const status=el('p','','Загрузка…');box.append(status);
    const source=link(preview.url,'Открыть источник');source.className='row active';box.append(source);
    try{
      const doc=await td('getWebPageInstantView',{url:preview.url,only_local:false});
      if(!box.isConnected)return;
      status.replaceWith(article(card,doc));event(card,'OpenInstantView');
    }catch{status.textContent='Быстрый просмотр недоступен.';}
  }
  function renderBody(card){
    const body=el('div','postBody'),gallery=el('div','gallery');body.append(gallery);
    card.messages.forEach((m,i)=>{
      const c=m.content;media(card,m,gallery);
      const value=card.translated?.[i]?.text?card.translated[i]:c.text||c.caption||c.description;
      if(value?.text)body.append(formatted(value));
      if(c.poll)body.append(poll(m));
      if(c.message?.blocks)body.append(article(card,c.message));
      const preview=c.link_preview;
      if(preview){const a=link(preview.url,preview.site_name||preview.display_url);a.className='preview';a.append(el('div','',preview.title));body.append(a);}
      if(preview?.instant_view_version)body.append(button('Быстрый просмотр',()=>instant(card,preview),'row active'));
    });
    if(card.translated)body.append(button('Показать оригинал',()=>{card.translated=null;renderBody(card);},'pill'));
    body.addEventListener('click',e=>{if(e.target.closest('a'))event(card,'OpenLink',{is_in_app:false});});
    if(card.body){unload(card.body);card.body.replaceWith(body);}else card.node.append(body);card.body=body;
  }
  async function translate(card,automatic=false){
    const opts=app.options,target=opts.recommended_newsfeed_translation_language_code||'ru';
    const anyText=card.messages.some(m=>m.content.text?.text||m.content.caption?.text);if(!anyText)return;
    const texts=card.recommended?(await td('translateNewsfeedMessages',{message_full_ids:card.messages.map(full),to_language_code:target})).texts:
      await Promise.all(card.messages.map(m=>m.content.text?.text||m.content.caption?.text?td('translateMessageText',{...ref(m),to_language_code:target,tone:''}):null));
    if(!texts.some(t=>t?.text)){if(!automatic)toast('Перевод недоступен');return;}
    if(card.node.isConnected){card.translated=texts;renderBody(card);}
  }
  function footer(card){
    const [m]=card.messages,info=m.interaction_info||{},bar=el('footer'),reactions=el('div','reactions');
    for(const r of info.reactions?.reactions||[]){
      if(!r.type.emoji)continue;
      const b=button(`${r.type.emoji} ${number.format(r.total_count)}`,()=>discussion.react(m,r.type,r.is_chosen),r.is_chosen?'selected':'');
      b.setAttribute('aria-pressed',String(r.is_chosen));reactions.append(b);
    }
    bar.append(action('heart','Реакции',()=>discussion.reactions(m)));
    if(info.reply_info)bar.append(action('comment','Комментарии',()=>discussion.comments(m),'',number.format(info.reply_info.reply_count)));
    const views=el('span','views');if(info.view_count){views.append(icon('eye'),number.format(info.view_count));}
    bar.append(views,action('save','В Избранное',()=>discussion.save(card.messages)),action('share','Переслать',()=>discussion.forward(card.messages)));
    card.node.querySelector('.reactions')?.remove();card.node.querySelector('footer')?.remove();card.node.append(reactions,bar);
  }
  async function original(card){
    const {link:url}=await td('getMessageLink',{...ref(card.messages[0]),media_timestamp:0,checklist_task_id:0,poll_option_id:'',for_album:card.messages.length>1,in_message_thread:false});
    const box=sheet('Публикация'),a=link(url,'Открыть в Telegram');a.className='row active';a.onclick=()=>event(card,'OpenMessage');box.append(a);
  }
  function menu(card){
    const [m]=card.messages,box=sheet('Публикация');
    const row=(name,label,fn)=>box.append(action(name,label,()=>{close();return fn();},'row',label));
    row('add','Управление подпиской',()=>discussion.subscription(m));
    if(card.messages.some(msg=>msg.content.text?.text||msg.content.caption?.text))row('language','Перевести',()=>translate(card));
    const plainText=card.messages.map(msg=>msg.content.text?.text||msg.content.caption?.text).filter(Boolean).join('\n\n');
    if(plainText)row('copy','Копировать текст',async()=>{
      try{await navigator.clipboard.writeText(plainText);toast('Текст скопирован');}
      catch{const box=sheet('Скопируйте текст'),field=el('textarea');field.rows=6;field.value=plainText;box.append(field);field.select();}
    });
    row('link','Копировать ссылку',async()=>{await discussion.copy(m);event(card,'CopyMessageLink');});
    row('share','Открыть оригинал',()=>original(card));
    if(card.recommended){
      for(const yes of [true,false])row(yes?'heart':'close',yes?'Интересно':'Неинтересно',async()=>{
        await td('setNewsfeedMessageInterest',{...ref(m),is_interesting:yes});if(!yes)remove(card);toast('Рекомендации обновлены');
      });
      row('hide','Скрыть канал',async()=>{
        await td('setNewsfeedChatIsHidden',{chat_id:m.chat_id,is_hidden:true});app.hide(m.chat_id);toast('Канал скрыт в рекомендациях');
      });
    }
  }
  function create(messages,recommended,rec){
    const [m]=messages,node=el('article','post'),card={messages,recommended,rec,node};
    const head=el('div','author'),avatar=ui.avatar('Канал',m.chat_id),byline=el('div','byline'),name=el('div','name','Канал');
    const when=date.format(new Date(m.date*1000))+(m.edit_date?' · изменено':'');
    byline.append(name,el('small','',when));byline.onclick=safe(()=>discussion.subscription(m));
    head.append(avatar,byline,action('more','Действия',()=>menu(card)));node.append(head);
    chat(m.chat_id).then(c=>{
      if(!node.isConnected)return;
      name.textContent=c.title;
      avatar.replaceChildren(el('span','avatar-initials',ui.initials(c.title)));
      avatar.style.backgroundColor=`hsl(${ui.hue(m.chat_id)},54%,55%)`;
      if(c.photo?.small||c.photo?.big)loadAvatar(avatar,c.photo);
    }).catch(()=>{});
    renderBody(card);footer(card);observed.set(node,card);observer.observe(node);
    for(const message of messages)byId.set(id(message),card);
    return card;
  }
  function unload(node){
    node.querySelectorAll('img,.avatar,.media-player').forEach(n=>lazy.unobserve(n));
    node.querySelectorAll('video,audio').forEach(media=>{animations.unobserve(media);media.pause();});
  }
  function remove(card){
    viewer.invalidate(card);
    const {node,messages}=card;
    finishView(node);observer.unobserve(node);unload(node);node.remove();
    for(const m of messages)byId.delete(id(m));
  }
  function update(u){
    const card=byId.get(u.chat_id+':'+u.message_id);if(!card)return;
    const m=card.messages.find(msg=>msg.id===u.message_id);
    if(u['@type']==='updateMessageInteractionInfo'){m.interaction_info=u.interaction_info;footer(card);}
    if(u['@type']==='updateMessageContent'){viewer.invalidate(card);m.content=u.new_content;card.translated=null;renderBody(card);}
  }
  function deleted(u){
    for(const mid of u.message_ids){
      const key=u.chat_id+':'+mid,card=byId.get(key);if(!card)continue;
      viewer.invalidate(card);byId.delete(key);card.messages=card.messages.filter(m=>m.id!==mid);
      if(!card.messages.length)remove(card);else{card.translated=null;renderBody(card);footer(card);}
    }
  }
  function extend(card,m){
    viewer.invalidate(card);card.messages.push(m);byId.set(id(m),card);renderBody(card);footer(card);
  }
  function clear(){
    viewer.close();
    for(const node of visible.keys())finishView(node);
    for(const cancel of [...fileCancels.values()])cancel();
    animations.disconnect();lazy.disconnect();observer.disconnect();byId.clear();fileWaiters.clear();downloadTasks.clear();
  }
  addEventListener('contextmenu',event=>{
    const node=event.target.closest?.('.post'),card=node&&observed.get(node);
    if(!card||event.target.closest('a,input,textarea,select'))return;
    event.preventDefault();menu(card);
  });
  window.posts={create,remove,update,deleted,clear,id,loadAvatar,extend};
})();
