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
  const downloadTasks=new Map();
  let lastAction=performance.now();
  for(const name of ['keydown','scroll','pointerdown']) addEventListener(name,()=>lastAction=performance.now(),{passive:true});
  function viewed(card) {
    if (!card.node.isConnected || document.hidden) return;
    if (card.ad) {
      td('viewNewsfeedSponsoredMessage',{message_id:card.ad.message_id}).catch(()=>{});
      observer.unobserve(card.node); return;
    }
    const [m]=card.messages;
    td('viewMessages',{chat_id:m.chat_id,message_ids:card.messages.map(x=>x.id),source,force_read:false}).catch(()=>{});
    if(!card.recommended) app.markRead(m);
  }
  function finishView(node) {
    const visit=visible.get(node); if(!visit)return;
    visible.delete(node); clearTimeout(visit.timer);
    const {card,started,height,seen}=visit;
    const ms=Math.round(performance.now()-started);
    if(ms<300||card.ad||!card.messages.length)return;
    const active=Math.round(Math.min(ms,Math.max(0,lastAction+15000-started)));
    td('sendMessageViewMetrics',{...ref(card.messages[0]),time_in_view_ms:ms,active_time_in_view_ms:active,
      height_to_viewport_ratio_per_mille:Math.round(height*1000/innerHeight),seen_range_ratio_per_mille:Math.min(1000,Math.round(seen*1000/height)),
      source,recommendation:card.rec}).catch(()=>{});
  }
  const observer=new IntersectionObserver(entries=>{
    for(const entry of entries){
      const node=entry.target, card=observed.get(node); if(!card||!node.isConnected) continue;
      if(!entry.isIntersecting||document.hidden){ finishView(node); continue; }
      if(!visible.has(node)){
        visible.set(node,{card,started:performance.now(),height:Math.max(1,entry.boundingClientRect.height),seen:0,timer:setTimeout(()=>viewed(card),600)});
        if(card.recommended && app.options.recommended_newsfeed_translation_language_code && !card.autoTried) {
          card.autoTried=true; translate(card,true).catch(()=>{});
        }
      }
      const item=visible.get(node); item.seen=Math.max(item.seen,entry.intersectionRect.height);
    }
  },{rootMargin:'-96px 0px 0px',threshold:[0,.25,.5,.75,1]});
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden)for(const node of visible.keys())finishView(node);
    else for(const node of document.querySelectorAll('.post')){ observer.unobserve(node); observer.observe(node); }
  });
  function event(card,kind,fields={}){
    td('sendNewsfeedEvent',{...ref(card.messages[0]),source,recommendation:card.rec,action:{'@type':'newsfeedAction'+kind,...fields},duration_ms:0}).catch(()=>{});
  }
  async function fileUrl(file) {
    if (!file?.id) throw Error('Файл недоступен');
    if(!file.local?.is_downloading_completed) {
      if(!downloadTasks.has(file.id))downloadTasks.set(file.id,td('downloadFile',{file_id:file.id,priority:12,offset:0,limit:0,synchronous:true}).finally(()=>downloadTasks.delete(file.id)));
      file=await downloadTasks.get(file.id);
    }
    if(!file.local?.is_downloading_completed||!file.local.path)throw Error('Не удалось загрузить файл');
    return 'https://media.bloodscroll.local/'+encodeURIComponent(file.local.path);
  }
  const lazy=new IntersectionObserver(entries=>{
    for(const e of entries) if(e.isIntersecting){ lazy.unobserve(e.target); e.target.loadMedia?.(); }
  },{rootMargin:'400px'});
  function photo(container, file, title, big, card) {
    const img=el('img'); img.alt=title; img.decoding='async';
    img.loadMedia=async()=>{
      try { img.src=await fileUrl(file); }
      catch { if(!big) return; const retry=button('Загрузить фото',()=>{retry.replaceWith(img);return img.loadMedia();});img.replaceWith(retry);return; }
      img.onerror=()=>{ if(big)img.alt='Фото недоступно'; else img.remove(); };
      if(!big)container.replaceChildren(img);
    };
    if(big){
      img.onclick=safe(async()=>{
        const box=sheet('Фото'); box.parentElement.classList.add('zoom'); const view=el('img','largePhoto'); view.src=img.src; box.append(view);
        event(card,'OpenMedia',{file_type:{'@type':'fileTypePhoto'}});
        if(big.id!==file.id)view.src=await fileUrl(big);
      });
      container.append(img); lazy.observe(img);
    } else {container.loadMedia=img.loadMedia; lazy.observe(container);}
  }
  function media(card,m,gallery) {
    const c=m.content;
    if(c.is_secret)return;
    if(c.has_spoiler){
      const reveal=button('Показать медиа',()=>{reveal.remove();media(card,{...m,content:{...c,has_spoiler:false}},gallery);});
      gallery.append(reveal); return;
    }
    const sizes=c.photo?.sizes || c.link_preview?.type?.photo?.sizes;
    if(sizes?.length){
      const target=sizes.find(s=>s.width>=780)||sizes.at(-1);
      photo(gallery,target.photo,'Фото',sizes.at(-1).photo,card); return;
    }
    const tracks=[['video','Видео','Video'],['video_note','Видеосообщение','VideoNote'],['animation','GIF','Animation'],['audio','Аудио','Audio'],['voice_note','Голосовое сообщение','VoiceNote']];
    for(const [key,name,kind] of tracks){
      const item=c[key],file=item?.[key]||item?.video||item?.voice;
      if(!file)continue;
      const size=file.size?` · ${(file.size/1048576).toFixed(1)} МБ`:'';
      const play=action('play',name,async()=>{
        play.textContent='Загрузка…';
        try {
          const node=el(key==='audio'||key==='voice_note'?'audio':'video'); node.controls=true; node.playsInline=true;
          node.src=await fileUrl(file); node.onerror=()=>{node.replaceWith(button('Открыть в Telegram',()=>original(card)));};
          play.replaceWith(node); event(card,'OpenMedia',{file_type:{'@type':'fileType'+kind}}); node.play().catch(()=>{});
        } finally { play.replaceChildren(icon('play'),name+size); }
      },'',name+size);
      gallery.append(play); return;
    }
    if(c.document && /\.(attheme|tdesktop-theme|tdesktop-palette)$/i.test(c.document.file_name)){
      gallery.append(button('Применить тему '+c.document.file_name,async()=>{await settingsUI.themeDocument(c.document);toast('Тема применена');}));
    } else if(c.document || (!c.text && !c.caption && !c.poll && !c.message?.blocks))gallery.append(button(c.document?.file_name||'Открыть вложение в Telegram',()=>original(card)));
  }
  function poll(m){
    const p=m.content.poll, node=el('div'), selected=new Set(); node.append(formatted(p.question));
    const save=button('Проголосовать',async()=>{
      if(!selected.size)return;
      await td('setPollAnswer',{...ref(m),option_ids:[...selected]}); toast('Голос отправлен');
    },'pill');
    for(const i of p.option_order?.length?p.option_order:p.options.keys()){
      const option=p.options[i]; if(!option)continue;
      const check=el('input'); check.type=p.allows_multiple_answers?'checkbox':'radio'; check.name='poll'+id(m);
      if(option.is_chosen){ check.checked=true; selected.add(i); }
      check.disabled=p.is_closed || (!p.allows_revoting && p.options.some(o=>o.is_chosen));
      check.onchange=()=>{ if(!p.allows_multiple_answers)selected.clear(); if(check.checked)selected.add(i); else selected.delete(i); };
      const label=el('label','row'); label.append(check,formatted(option.text)); if(p.can_see_results)label.append(option.vote_percentage+'%');node.append(label);
    }
    if(!p.is_closed)node.append(save); return node;
  }
  function article(card,doc){
    return articleView(doc,(content,gallery)=>media(card,{content},gallery),()=>original(card));
  }
  async function instant(card,preview){
    const box=sheet(preview.site_name||'Быстрый просмотр'); box.parentElement.classList.add('reader');
    const status=el('p','','Загрузка…');box.append(status);
    const source=link(preview.url,'Открыть источник');source.className='row active';box.append(source);
    try{
      const doc=await td('getWebPageInstantView',{url:preview.url,only_local:false});
      if(!box.isConnected)return;
      status.replaceWith(article(card,doc));event(card,'OpenInstantView');
    }catch{status.textContent='Быстрый просмотр недоступен.';}
  }
  function renderBody(card){
    const body=el('div','postBody'), gallery=el('div','gallery'); body.append(gallery);
    card.messages.forEach((m,i)=>{
      const c=m.content; media(card,m,gallery);
      const value=card.translated?.[i]?.text ? card.translated[i] : c.text||c.caption||c.description;
      if(value?.text)body.append(formatted(value));
      if(c.poll)body.append(poll(m));
      if(c.message?.blocks)body.append(article(card,c.message));
      const preview=c.link_preview;
      if(preview){const a=link(preview.url,preview.site_name||preview.display_url); a.className='preview'; a.append(el('div','',preview.title)); body.append(a);}
      if(preview?.instant_view_version)body.append(button('Быстрый просмотр',()=>instant(card,preview),'row active'));
    });
    if(card.translated)body.append(button('Показать оригинал',()=>{ card.translated=null; renderBody(card); },'pill'));
    body.addEventListener('click',e=>{ if(e.target.closest('a'))event(card,'OpenLink',{is_in_app:false}); });
    if(card.body)card.body.replaceWith(body); else card.node.append(body); card.body=body;
  }
  async function translate(card,automatic=false){
    const opts=app.options, target=opts.recommended_newsfeed_translation_language_code||'ru';
    const anyText=card.messages.some(m=>m.content.text?.text || m.content.caption?.text); if(!anyText)return;
    const texts=card.recommended?(await td('translateNewsfeedMessages',{message_full_ids:card.messages.map(full),to_language_code:target})).texts:
      await Promise.all(card.messages.map(m=>m.content.text?.text||m.content.caption?.text?td('translateMessageText',{...ref(m),to_language_code:target,tone:''}):null));
    if(!texts.some(t=>t?.text)){ if(!automatic)toast('Перевод недоступен'); return; }
    if(card.node.isConnected){card.translated=texts; renderBody(card);}
  }
  function footer(card) {
    const [m]=card.messages, info=m.interaction_info||{}, bar=el('footer'), reactions=el('div','reactions');
    for(const r of info.reactions?.reactions||[]){
      if(!r.type.emoji)continue;
      const b=button(`${r.type.emoji} ${number.format(r.total_count)}`,()=>discussion.react(m,r.type,r.is_chosen),r.is_chosen?'selected':'');
      b.setAttribute('aria-pressed',String(r.is_chosen)); reactions.append(b);
    }
    bar.append(action('heart','Реакции',()=>discussion.reactions(m)));
    if(info.reply_info)bar.append(action('comment','Комментарии',()=>discussion.comments(m),'',number.format(info.reply_info.reply_count)));
    const views=el('span','views'); if(info.view_count){views.append(icon('eye'),number.format(info.view_count));}
    bar.append(views,action('save','В Избранное',()=>discussion.save(card.messages)),action('share','Переслать',()=>discussion.forward(card.messages)));
    card.node.querySelector('.reactions')?.remove(); card.node.querySelector('footer')?.remove(); card.node.append(reactions,bar);
  }
  async function original(card) {
    const {link:url}=await td('getMessageLink',{...ref(card.messages[0]),media_timestamp:0,checklist_task_id:0,poll_option_id:'',for_album:card.messages.length>1,in_message_thread:false});
    const box=sheet('Публикация'), a=link(url,'Открыть в Telegram'); a.className='row active'; a.onclick=()=>event(card,'OpenMessage'); box.append(a);
  }
  function menu(card){
    const [m]=card.messages, box=sheet('Публикация');
    const row=(name,label,fn)=>box.append(action(name,label,()=>{close();return fn();},'row',label));
    row('add','Управление подпиской',()=>discussion.subscription(m));
    if(card.messages.some(msg=>msg.content.text?.text || msg.content.caption?.text))row('language','Перевести',()=>translate(card));
    row('link','Копировать ссылку',async()=>{ await discussion.copy(m); event(card,'CopyMessageLink'); });
    row('share','Открыть оригинал',()=>original(card));
    if(card.recommended){
      for(const yes of [true,false])row(yes?'heart':'close',yes?'Интересно':'Неинтересно',async()=>{
        await td('setNewsfeedMessageInterest',{...ref(m),is_interesting:yes}); if(!yes)remove(card); toast('Рекомендации обновлены');
      });
      row('hide','Скрыть канал',async()=>{
        await td('setNewsfeedChatIsHidden',{chat_id:m.chat_id,is_hidden:true}); app.hide(m.chat_id); toast('Канал скрыт в рекомендациях');
      });
    }
  }
  function create(messages,recommended,rec){
    const [m]=messages, node=el('article','post'), card={messages,recommended,rec,node};
    const head=el('div','author'), avatar=el('span','avatar'), byline=el('div','byline'), name=el('div','name','Канал');
    const when=date.format(new Date(m.date*1000))+(m.edit_date?' · изменено':'');
    byline.append(name,el('small','',when)); byline.onclick=safe(()=>discussion.subscription(m));
    head.append(avatar,byline,action('more','Действия',()=>menu(card))); node.append(head);
    chat(m.chat_id).then(c=>{
      if(!node.isConnected)return;
      name.textContent=c.title; avatar.textContent=c.title.split(/\s+/).slice(0,2).map(s=>[...s][0]).join('').toUpperCase();
      avatar.style.backgroundColor=`hsl(${Math.abs(m.chat_id)%360},54%,55%)`;
      if(c.photo?.small)photo(avatar,c.photo.small,'',null,card);
    }).catch(()=>{});
    renderBody(card); footer(card); observed.set(node,card); observer.observe(node);
    for(const message of messages)byId.set(id(message),card);
    return card;
  }
  function sponsored(ad){
    const node=el('article','post'); node.append(el('small','','Реклама'),el('h4','',ad.title),formatted(ad.content.text||ad.content.caption));
    const a=link(ad.sponsor.url,ad.button_text); a.className='row active';
    a.onclick=()=>td('clickNewsfeedSponsoredMessage',{message_id:ad.message_id,is_media_click:false,from_fullscreen:false}).catch(()=>{});
    node.append(a);
    if(ad.can_be_reported){
      const report=async(option_id='')=>{
        const result=await td('reportNewsfeedSponsoredMessage',{message_id:ad.message_id,option_id});
        if(result.options){
          const box=sheet(result.title);
          for(const choice of result.options)box.append(button(choice.text,()=>report(choice.id),'row'));
        }else{
          close();
          if(result['@type']==='reportSponsoredResultPremiumRequired')toast('Нужен Telegram Premium');
          else if(result['@type']==='reportSponsoredResultFailed')toast('Не удалось отправить жалобу');
          else{node.remove();toast('Готово');}
        }
      };
      node.append(button('Пожаловаться',()=>report(),'row'));
    }
    observed.set(node,{ad,node}); observer.observe(node); return node;
  }
  function remove(card){
    const {node,messages}=card;
    finishView(node); observer.unobserve(node); node.querySelectorAll('img,.avatar').forEach(n=>lazy.unobserve(n)); node.remove();
    for(const m of messages)byId.delete(id(m));
  }
  function update(u){
    const card=byId.get(u.chat_id+':'+u.message_id); if(!card)return;
    const m=card.messages.find(msg=>msg.id===u.message_id);
    if(u['@type']==='updateMessageInteractionInfo'){m.interaction_info=u.interaction_info;footer(card);}
    if(u['@type']==='updateMessageContent'){m.content=u.new_content;card.translated=null;renderBody(card);}
  }
  function deleted(u){
    for(const mid of u.message_ids){
      const key=u.chat_id+':'+mid, card=byId.get(key); if(!card)continue;
      byId.delete(key); card.messages=card.messages.filter(m=>m.id!==mid);
      if(!card.messages.length)remove(card);else{card.translated=null;renderBody(card);footer(card);}
    }
  }
  function clear(){
    for(const node of visible.keys())finishView(node);
    lazy.disconnect(); observer.disconnect(); byId.clear(); downloadTasks.clear();
  }
  window.posts={create,remove,update,deleted,clear,id,sponsored};
})();
