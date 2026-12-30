'use strict';
(() => {
  const {el,action,button,safe,sheet,close,toast,chat}=ui;
  function row(box,icon,title,handler){
    const b=action(icon,title,handler,'row',title); box.append(b); return b;
  }
  function check(box,text,checked){
    const label=el('label','row'),input=el('input'); input.type='checkbox'; input.checked=checked;
    label.append(input,text);box.append(label);return input;
  }
  async function interests(){
    const box=sheet('Интересы'), hint=el('p','','Загрузка…');box.append(hint);
    const data=await td('getNewsfeedInterestCategories'); if(!box.isConnected)return;
    hint.textContent=data.categories.length?'Выберите темы для рекомендаций Telegram.':'Telegram не прислал список интересов.';
    const ids=new Set(data.selected_category_ids);
    for(const category of data.categories){
      const chip=button([category.emoji,category.title].filter(Boolean).join(' '),()=>{
        if(ids.has(category.id))ids.delete(category.id);else ids.add(category.id);
        paint();
      },'pill');
      function paint(){chip.classList.toggle('selected',ids.has(category.id));chip.setAttribute('aria-pressed',String(ids.has(category.id)));}
      paint(); box.append(chip);
    }
    if(data.categories.length)box.append(button('Сохранить',async()=>{
      await td('setNewsfeedInterestCategories',{category_ids:[...ids]}); close(); app.reload(true);
    },'primary'));
  }
  async function hidden(){
    const box=sheet('Скрытые каналы'), search=el('input'), list=el('div'); search.type='search'; search.placeholder='Найти канал';
    box.append(search,list); let request=0;
    const load=safe(async(offset='')=>{
      const seq=++request;
      if(!offset)list.replaceChildren();
      const waiting=el('p','','Загрузка…');list.append(waiting);
      let data;
      try{data=await td('getNewsfeedHiddenChats',{query:search.value.trim(),offset,limit:30});}finally{waiting.remove();}
      if(!box.isConnected||request!==seq)return;
      for(const entry of data.chats){
        const label=el('span','','Канал'), item=el('div','row'); label.style.flex='1';
        chat(entry.chat_id).then(c=>label.textContent=c.title).catch(()=>{});
        item.append(label,button('Вернуть',async()=>{
          await td('setNewsfeedChatIsHidden',{chat_id:entry.chat_id,is_hidden:false});
          app.hidden.delete(entry.chat_id); item.remove();toast('Канал возвращён в рекомендации');
        },'pill'));list.append(item);
      }
      if(!list.children.length)list.append(el('p','','Нет скрытых каналов'));
      if(data.next_offset && data.next_offset!==offset){const more=button('Показать ещё',()=>{more.remove();return load(data.next_offset);},'row active');list.append(more);}
    });
    let timer;search.oninput=()=>{clearTimeout(timer);request++;timer=setTimeout(()=>load(),350);}; await load();
  }
  function sources(){
    const box=sheet('Источники'),opts=app.options;
    const exclude=check(box,'Исключить архив',opts.exclude_archived_chats);
    box.append(el('h4','','Папки Telegram'),el('p','','Без выбранных папок отображаются все подписки. Каналы, добавленные только в новости, включены всегда.'));
    const selected=new Set(opts.chat_folder_ids||[]);
    for(const folder of app.folders){
      const input=check(box,folder.name.text.text,selected.has(folder.id));
      input.onchange=()=>input.checked?selected.add(folder.id):selected.delete(folder.id);
    }
    box.append(button('Сохранить',async()=>{
      const settings={exclude_archived_chats:exclude.checked,chat_folder_ids:[...selected]};
      await td('setNewsfeedSources',settings); Object.assign(app.options,settings);close(); if(!app.recommended)app.reload(true);
    },'primary'));
  }
  function translation(){
    const box=sheet('Перевод рекомендаций'),opts=app.options, select=el('select');
    const selected=opts.recommended_newsfeed_translation_language_code||'';
    const languages={'':'Отключён',ru:'Русский',en:'Английский',uk:'Украинский',de:'Немецкий',fr:'Французский',es:'Испанский',it:'Итальянский',zh:'Китайский',ja:'Японский',tr:'Турецкий',kk:'Казахский'};
    if(!languages[selected])languages[selected]=selected;
    for(const [code,label] of Object.entries(languages)) select.append(new Option(label,code,false,selected===code));
    box.append(el('p','','Переводить видимые публикации на язык:'),select);
    const ignore=el('input'); ignore.style.width='100%'; ignore.type='text';ignore.placeholder='Например: ru, en';
    ignore.value=(opts.recommended_newsfeed_do_not_translate_language_codes||[]).join(', ');
    box.append(el('p','','Не переводить с языков (коды через запятую):'),ignore);
    box.append(button('Применить',async()=>{
      const skip=ignore.value.trim().split(/[ ,]+/).filter(Boolean);
      if(skip.some(code=>!/^([a-z]{2,3})(-[a-zA-Z]{2,4})?$/.test(code)))throw Error('Проверьте коды языков');
      await td('setRecommendedNewsfeedTranslationSettings',{language_code:select.value,do_not_translate_language_codes:skip});
      app.options.recommended_newsfeed_translation_language_code=select.value;
      app.options.recommended_newsfeed_do_not_translate_language_codes=skip;
      close();if(app.recommended)app.reload(false);
    },'primary'));
  }
  function appearance(){
    const box=sheet('Оформление');
    for(const [code,title] of [['auto','Как в системе'],['light','Дневная'],['dark','Ночная'],['custom','Импортированная']]){
      const active=themes.mode()===code;
      const b=row(box,active?'check':'color',title,()=>{
        try{themes.apply(code);appearance();}catch{toast('Сначала импортируйте файл темы Telegram');}
      }); b.classList.toggle('active',active);
    }
    const input=el('input'); input.type='file';input.accept='.attheme,.tdesktop-theme,.tdesktop-palette';input.hidden=true;
    input.onchange=safe(async()=>{
      if(!input.files[0])return;
      try{ await themes.import(input.files[0]); appearance();toast('Тема применена'); }
      catch(err){toast('Не удалось импортировать тему: '+err.message);}finally{input.value='';}
    });box.append(input);
    row(box,'folder','Импорт из Telegram',()=>input.click());
    box.append(el('p','','Выберите файл .attheme, .tdesktop-theme или .tdesktop-palette. Цвета и фон сохраняются на этом устройстве.'));
    if(app.chatThemes.length){
      box.append(el('h4','','Темы чатов из Telegram'),el('p','','Применить цвета выбранной темы к новостям.'));
      for(const t of app.chatThemes){
        box.append(button(t.name,async()=>{
          const dark=document.documentElement.style.colorScheme==='dark', theme=dark?t.dark_settings:t.light_settings;
          const fill=theme.background?.type?.fill;
          const hex=n=>'#'+(n&0xffffff).toString(16).padStart(6,'0');
          const bg=fill?.color??fill?.top_color??fill?.colors?.[0]??(dark?0x0e1621:0xdbe9d4);
          const p=`windowBg: ${dark?'#17212b':'#ffffff'};\nhistoryBg: ${hex(bg)};\nwindowActiveTextFg: ${hex(theme.accent_color)};`;
          await themes.import(new File([p],'telegram.tdesktop-palette'));appearance();
        },'pill'));
      }
    }
  }
  function menu(){
    const box=sheet('Настройки');
    if(app.me)box.append(el('p','',[app.me.first_name,app.me.last_name].filter(Boolean).join(' ')));
    row(box,'heart','Интересы',interests);row(box,'folder','Источники',sources);row(box,'hide','Скрытые каналы',hidden);
    row(box,'language','Перевод рекомендаций',translation);row(box,'color','Оформление',appearance);
    row(box,'compact',app.options.use_expanded_view?'Компактные публикации':'Крупные публикации',async()=>{await app.toggleLayout();close();});
    const input=check(box,'Продолжать с прочитанного в «Добавленных»',app.resume);
    input.onchange=()=>{app.resume=input.checked;localStorage.setItem('bloodscroll.resume',String(app.resume));};
    row(box,'exit','Выйти из аккаунта',()=>{
      const confirm=sheet('Выйти из BloodScroll?');confirm.append(el('p','','Сеанс Telegram на этом устройстве завершится. Ключи API будут удалены из настроек.'));
      confirm.append(button('Выйти',async()=>{await td('logOut');auth.forget();close();},'row danger'),button('Отмена',close,'row'));
    }).classList.add('danger');
    box.append(el('p','','BloodScroll 1.0 · Неофициальный клиент Telegram'));
  }
  window.settingsUI={menu,interests};
})();
