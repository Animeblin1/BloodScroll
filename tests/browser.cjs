// Run with playwright-core and installed Chrome after building the WASM bundle.
const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
async function run(browser, mobile) {
  const page=await browser.newPage({viewport:mobile?{width:360,height:740}:{width:1080,height:800},colorScheme:mobile?'light':'dark'});
  page.setDefaultTimeout(4500);
  const errors=[];
  page.on('pageerror',err=>errors.push(err.message));
  page.on('console',msg=>{ if(msg.type()==='error')errors.push(msg.text()); });
  await page.route('**/*',route=>{
    const url=new URL(route.request().url());
    if(url.hostname!=='app.bloodscroll.local')return route.abort();
    const file=path.resolve(__dirname,'../web',url.pathname.slice(1));
    if(!file.startsWith(path.resolve(__dirname,'../web')+path.sep)||!fs.existsSync(file))return route.fulfill({status:404});
    return route.fulfill({path:file,headers:{'Content-Security-Policy':"default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; form-action 'none'; base-uri 'none'"}});
  });
  await page.addInitScript(mobile=>{
    window.sent=[];
    function send(json){
      const q=JSON.parse(json); sent.push(q);
      function message(i,content,album='0'){
        return {'@type':'message',id:i,chat_id:-1000000000-i%2,date:1798600000-i,media_album_id:album,
          content:{'@type':'messageText',text:{text:content,entities:[{offset:0,length:6,type:{'@type':'textEntityTypeBold'}}]}},
          interaction_info:{reply_info:{reply_count:3},view_count:3120,reactions:{reactions:[{type:{'@type':'reactionTypeEmoji',emoji:'👍'},total_count:42,is_chosen:false}]}}};
      }
      const data={
        getAuthorizationState:{'@type':'authorizationStateWaitTdlibParameters'},
        getLinkPreview:{title:'Небо',type:{'@type':'linkPreviewTypeTheme',documents:[{file_name:'sky.attheme',document:{id:99,size:27}}]}},
        downloadFile:{id:99,size:27,local:{is_downloading_completed:true}},readFilePart:{data:btoa('actionBarDefault=#ff0099ff\n')},
        getWebPageInstantView:{is_full:true,blocks:[{'@type':'pageBlockParagraph',text:{'@type':'richTextBold',text:{'@type':'richTextPlain',text:'Текст статьи'}}}]},
        getMe:{id:123,first_name:'Алексей'},
        getOption:{'@type':'optionValueBoolean',value:q.name==='is_newsfeed_available'},
        getRecommendedNewsfeed:{recommendation_id:'12345',items:!q.refresh&&sent.filter(v=>v['@type']==='getRecommendedNewsfeed').length>1?[]:
          ['Запуск новой обсерватории','Дайджест технологий','Снимки экспедиции','Погода на выходных','Походы по Алтаю','Прогулка по городу'].map((t,i)=>({message:message(i+1,t+'\n\nПроверка отображения новости в общей ленте. Здесь текст из тестового источника.'),recommendation_rank:i}))},
        getNewsfeedSponsoredMessages:{messages:[],messages_before_first:3,messages_between:3},
        getChat:{title:q.chat_id%2?'Наука и космос':'Новости технологий',type:{is_channel:true,supergroup_id:41}},
        getSupergroup:{status:{'@type':'chatMemberStatusLeft'}},toggleChatIsHiddenFromChatLists:{'@type':'chatJoinResultSuccess'},
        getNewsfeed:{messages:q.from_position?[message(34,'Второе сообщение')]:[message(30,'Первое сообщение','9223372036854775807'),message(32,'Подпись альбома','9223372036854775807'),message(34,'Второе сообщение')]},
        searchRecommendedNewsfeed:{items:[{message:message(1,'Итоги поиска')}]},
        getNewsfeedInterestCategories:{categories:[{title:'Путешествия',id:10}],selected_category_ids:[]},
        getMessageThread:{chat_id:-10001,message_thread_id:5,messages:[]},getMessageThreadHistory:{messages:[]},
        getMessageAvailableReactions:{popular_reactions:[{type:{'@type':'reactionTypeEmoji',emoji:'🔥'}}]},
        getNewsfeedHiddenChats:{chats:[]},createPrivateChat:{id:123},forwardMessages:{messages:[{id:1}]}
      }[q['@type']] || {'@type':'ok'};
      setTimeout(()=>window.receiveTD(JSON.stringify({...data,'@extra':q['@extra']})),2);
    }
    if(mobile)window.Android={send};else window.chrome.webview={postMessage:send};
  },mobile);
  try {
    await page.goto('https://app.bloodscroll.local/index.html');
    await page.locator('#login [name=api_id]').waitFor();
    const shot=async label=>{if(process.env.PREVIEW_DIR)await page.screenshot({path:path.join(process.env.PREVIEW_DIR,`${mobile?'android':'windows'}-${label}.png`)});};
    await shot('login');
    await page.evaluate(()=>receiveTD({'@type':'updateAuthorizationState',authorization_state:{'@type':'authorizationStateWaitPhoneNumber'}}));
    await page.getByText('Войти по QR-коду').click();
    await page.evaluate(()=>receiveTD({'@type':'updateAuthorizationState',authorization_state:{'@type':'authorizationStateWaitOtherDeviceConfirmation',link:'tg://login?token=testing'}}));
    await page.locator('#login canvas, #login img, #login .auth-qr svg').first().waitFor();
    await page.waitForFunction(()=>window.QRCode && document.querySelector('#login canvas')?.height>150);
    await page.evaluate(()=>receiveTD({'@type':'updateAuthorizationState',authorization_state:{'@type':'authorizationStateReady'}}));
    await page.locator('article .name').first().getByText('Наука и космос').waitFor();
    assert.equal(await page.locator('article').count(),6);
    assert(await page.evaluate(()=>document.documentElement.scrollWidth===innerWidth));
    await shot('feed');
    const click=label=>page.getByRole('button',{name:label,exact:true}).first().click();
    await page.evaluate(()=>receiveTD({'@type':'updateMessageContent',message_id:1,chat_id:-1000000001,new_content:{'@type':'messageText',text:{text:'Статья',entities:[]},link_preview:{instant_view_version:1,site_name:'Новости',url:'https://example.org/'}}}));
    await click('Быстрый просмотр'); await page.locator('.article strong').getByText('Текст статьи').waitFor(); await click('Закрыть');
    await click('В Избранное'); await page.waitForFunction(()=>sent.some(q=>q['@type']==='forwardMessages'&&q.chat_id===123));
    await click('Реакции'); await page.getByText('🔥',{exact:true}).click();
    await page.waitForFunction(()=>sent.some(q=>q['@type']==='addMessageReaction'));
    await click('Комментарии');await page.locator('textarea').fill('черновик');await click('Закрыть');
    await click('Действия');await click('Управление подпиской');await click('Добавить только в новости');await click('Подтвердить');
    await page.waitForFunction(()=>sent.some(q=>q['@type']==='toggleChatIsHiddenFromChatLists'&&q.is_hidden_from_chat_lists));
    assert(!await page.evaluate(()=>sent.some(q=>q['@type']==='sendMessage')));
    await click('Добавленные');await page.getByText('Вы всё посмотрели').waitFor();
    assert.equal(await page.locator('article').count(),2);
    assert.equal(await page.locator('article').first().locator('.formatted').count(),2);
    await click('Поиск');const input=page.locator('#search input');await input.fill('второе');await input.press('Enter');
    await page.waitForFunction(()=>document.querySelectorAll('article').length===1);
    await click('Закрыть поиск'); await click('Для вас');await click('Обновить');
    await page.waitForFunction(()=>sent.some(q=>q['@type']==='getRecommendedNewsfeed'&&q.refresh));
    await click('Настройки');await click('Оформление');await click('Ночная');await click('Закрыть');
    assert.equal(await page.evaluate(()=>themes.mode()),'dark');
    await click('Настройки');await click('Оформление');await click('Тема по ссылке');
    await page.locator('input[type=url]').fill('https://t.me/addtheme/sky');await click('Получить тему');await click('sky.attheme');
    await page.waitForFunction(()=>themes.mode()==='custom');
    assert.equal(await page.evaluate(()=>document.documentElement.style.getPropertyValue('--header')),'#0099ff');await click('Закрыть');
    await click('Настройки');await click('Интересы');await click('Путешествия');await click('Сохранить');
    await page.waitForFunction(()=>sent.some(q=>q['@type']==='setNewsfeedInterestCategories'&&q.category_ids[0]===10));
    await page.evaluate(()=>receiveTD({'@type':'updateAuthorizationState',authorization_state:{'@type':'authorizationStateClosed'}}));
    assert.equal(await page.locator('article').count(),0);
    assert.deepEqual(errors,[]);
    console.log(mobile?'Android':'Windows','bridge fixture OK');
  }catch(e){ console.error(errors,await page.locator('body').innerText().then(s=>s.slice(0,500)));throw e; }
  finally{await page.close();}
}
(async()=>{const browser=await chromium.launch({channel:'chrome',headless:true});try{await run(browser,true);await run(browser,false);}finally{await browser.close();}})().catch(err=>{console.error(err);process.exitCode=1;});
