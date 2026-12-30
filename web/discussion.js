(() => {
  'use strict';

  const ref = m => ({ chat_id: m.chat_id, message_id: m.id });
  const note = text => ui.el('div', 'disc-note', text);
  const failed = m => !m || m.sending_state?.['@type'] === 'messageSendingStateFailed';

  function finish(sheet, text) {
    if (sheet.isConnected) ui.close();
    ui.toast(text);
  }

  function confirmAction(title, text, label, action, danger = false) {
    const sheet = ui.sheet(title);
    const cancel = ui.button('Отмена', () => ui.close());
    const submit = ui.button(label, async () => {
      if (submit.disabled || !sheet.isConnected) return;
      submit.disabled = cancel.disabled = true;
      try {
        finish(sheet, await action());
      } finally {
        submit.disabled = cancel.disabled = false;
      }
    }, danger ? 'disc-danger' : 'primary');
    const controls = ui.el('div', 'disc-actions');
    controls.append(cancel, submit);
    sheet.append(ui.el('p', 'disc-target', text), controls);
  }

  async function senderName(sender) {
    if (sender.chat_id) return (await ui.chat(sender.chat_id)).title;
    const user = await td('getUser', { user_id: sender.user_id });
    return [user.first_name, user.last_name].filter(Boolean).join(' ') || 'Удалённый аккаунт';
  }

  const mediaNames = {
    messagePhoto: 'Фото', messageVideo: 'Видео', messageAnimation: 'GIF', messageAudio: 'Аудио',
    messageSticker: 'Стикер', messageVideoNote: 'Видеосообщение', messageVoiceNote: 'Голосовое сообщение',
    messageDocument: 'Файл', messagePoll: 'Опрос', messageLocation: 'Геопозиция', messageContact: 'Контакт'
  };

  function comment(m, names) {
    const item = ui.el('article', 'disc-comment');
    const header = ui.el('div', 'disc-header');
    const sender = m.sender_id;
    const author = ui.el('strong', '', m.is_outgoing ? 'Вы' : m.author_signature || 'Участник');
    const seed = sender?.chat_id || sender?.user_id || m.id;
    const avatar = ui.avatar(author.textContent, seed, 32);
    if (!m.is_outgoing && sender) {
      const key = sender.chat_id ? `c${sender.chat_id}` : `u${sender.user_id}`;
      if (!names.has(key)) names.set(key, senderName(sender).catch(() => author.textContent));
      names.get(key).then(name => {
        if (!item.isConnected) return;
        author.textContent = name;
        // A late name response must not wipe an already-loaded photo.
        if (!avatar.querySelector('img')) avatar.replaceChildren(ui.el('span', 'avatar-initials', ui.initials(name)));
      });
      const load = sender.chat_id ? ui.chat(sender.chat_id) : ui.user(sender.user_id);
      // user has profile_photo:profilePhoto; only chat has photo:chatPhotoInfo.
      load.then(entity => { if (item.isConnected) ui.fillAvatar(avatar, entity.photo ?? entity.profile_photo); }).catch(() => {});
    }
    const date = m.date ? new Date(m.date * 1000).toLocaleString('ru-RU', {
      day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit'
    }) : '';
    header.append(author, ui.el('span', '', m.sending_state ? 'Отправляется…' : date));
    item.append(avatar, ui.el('div', 'disc-body')); 
    item.lastChild.append(header);
    const content = m.content || {};
    const text = content.text || content.caption;
    const body = item.querySelector('.disc-body');
    if (text?.text) body.append(ui.formatted(text));
    else body.append(note(content.sticker?.emoji || content.document?.file_name || mediaNames[content['@type']] || 'Вложение'));
    return item;
  }

  function emojiInput(input) {
    const picker = ui.el('details', 'disc-picker');
    const grid = ui.el('div', 'disc-emoji');
    picker.append(ui.el('summary', '', 'Эмодзи'), grid);
    for (const emoji of '😀 😍 😂 🥰 😢 😮 🤔 😎 🙏 ❤️ 👍 👎 👏 🔥 🎉 💯'.split(' ')) {
      const button = ui.button(emoji, () => {
        if (input.disabled) return;
        input.setRangeText(emoji, input.selectionStart, input.selectionEnd, 'end');
        input.dispatchEvent(new Event('input'));
        input.focus();
      });
      button.type = 'button';
      grid.append(button);
    }
    return picker;
  }

  async function comments(m) {
    const sheet = ui.sheet('Комментарии');
    const status = note('Загрузка обсуждения…');
    sheet.append(status);
    let thread;
    try {
      thread = await td('getMessageThread', ref(m));
    } catch (error) {
      status.textContent = `Обсуждение недоступно. ${error.message}`;
      return;
    }
    if (!sheet.isConnected) return;
    const { chat_id, message_thread_id } = thread;
    if (!chat_id || !message_thread_id) {
      status.textContent = 'Для этой публикации нет обсуждения.';
      return;
    }

    const form = ui.el('form', 'disc-form');
    const input = ui.el('textarea', 'disc-input');
    input.rows = 2;
    input.placeholder = 'Ваш комментарий';
    input.setAttribute('aria-label', input.placeholder);
    const submit = ui.el('button', 'primary', 'Отправить');
    submit.type = 'submit';
    submit.disabled = true;
    input.addEventListener('input', () => { submit.disabled = !input.value.trim(); });
    const actions = ui.el('div', 'disc-actions');
    actions.append(emojiInput(input), submit);
    form.append(input, actions);
    const list = ui.el('div');
    const names = new Map();
    // History includes the cursor and can include the discussion's root album.
    const seen = new Set([message_thread_id, ...(thread.messages || []).map(x => x.id)]);
    let cursor = 0;
    const more = ui.button('Загрузить ещё', load, 'row');
    sheet.append(form, list, more);

    async function load() {
      if (more.disabled || !sheet.isConnected) return;
      more.disabled = true;
      more.textContent = 'Загрузка…';
      status.textContent = 'Сначала новые';
      try {
        const page = await td('getMessageThreadHistory', {
          ...ref(m), from_message_id: cursor, offset: 0, limit: 30
        });
        if (!sheet.isConnected) return;
        const messages = page.messages.filter(Boolean);
        for (const reply of messages) {
          if (seen.has(reply.id)) continue;
          seen.add(reply.id);
          list.append(comment(reply, names));
        }
        const oldest = messages.at(-1)?.id;
        if (!oldest || oldest === cursor || oldest <= message_thread_id) more.remove();
        cursor = oldest;
        if (!list.childElementCount) status.textContent = 'Пока нет комментариев.';
      } catch (error) {
        status.textContent = `Не удалось загрузить комментарии. ${error.message}`;
      } finally {
        more.disabled = false;
        more.textContent = cursor ? 'Загрузить ещё' : 'Повторить';
      }
    }

    form.addEventListener('submit', async event => {
      event.preventDefault();
      const text = input.value.trim();
      if (!text || input.disabled || !sheet.isConnected) return;
      input.disabled = submit.disabled = true;
      try {
        const sent = await td('sendMessage', {
          chat_id,
          topic_id: { '@type': 'messageTopicThread', message_thread_id },
          reply_to: {
            '@type': 'inputMessageReplyToMessage', message_id: message_thread_id,
            quote: null, checklist_task_id: 0, poll_option_id: ''
          },
          options: null,
          reply_markup: null,
          input_message_content: {
            '@type': 'inputMessageText', text: { '@type': 'formattedText', text, entities: [] }, clear_draft: false
          }
        });
        if (failed(sent)) throw new Error(sent?.sending_state?.error?.message || 'Ошибка Telegram');
        input.value = '';
        if (!sheet.isConnected || seen.has(sent.id)) return;
        seen.add(sent.id);
        list.prepend(comment(sent, names));
        status.textContent = 'Сначала новые';
      } catch (error) {
        ui.toast(`Не удалось отправить комментарий. ${error.message}`);
      } finally {
        input.disabled = false;
        submit.disabled = !input.value.trim();
      }
    });
    await load();
  }

  async function react(m, reactionType, isChosen) {
    if (!['reactionTypeEmoji', 'reactionTypeCustomEmoji'].includes(reactionType?.['@type'])) {
      throw new Error('Эта реакция не поддерживается.');
    }
    const fields = { ...ref(m), reaction_type: reactionType };
    if (isChosen) return td('removeMessageReaction', fields);
    return td('addMessageReaction', { ...fields, is_big: false, update_recent_reactions: true });
  }

  async function reactions(m) {
    const sheet = ui.sheet('Реакции');
    const status = note('Загрузка…');
    sheet.append(status);
    let available;
    try {
      available = await td('getMessageAvailableReactions', { ...ref(m), row_size: 6 });
    } catch (error) {
      status.textContent = `Не удалось загрузить реакции. ${error.message}`;
      return;
    }
    if (!sheet.isConnected) return;
    const key = type => type.emoji || type.custom_emoji_id;
    const chosen = new Map((m.interaction_info?.reactions?.reactions || [])
      .filter(r => r.is_chosen).map(r => [key(r.type), r.type]));
    const options = new Map(chosen);
    for (const group of [available.top_reactions, available.recent_reactions, available.popular_reactions]) {
      for (const { type, needs_premium } of group || []) {
        if (key(type) && !needs_premium && !available.unavailability_reason) options.set(key(type), type);
      }
    }
    const grid = ui.el('div', 'disc-emoji');
    const custom = new Map();
    let busy = false;
    for (const [id, type] of options) {
      if (!id) continue;
      const active = chosen.has(id);
      const button = ui.button(type.emoji || '✦', async () => {
        if (busy || !sheet.isConnected) return;
        busy = true;
        try {
          await react(m, type, active);
          finish(sheet, active ? 'Реакция убрана' : 'Реакция добавлена');
        } finally {
          busy = false;
        }
      });
      button.setAttribute('aria-pressed', String(active));
      button.title = active ? 'Убрать реакцию' : 'Добавить реакцию';
      if (type.custom_emoji_id) {
        button.disabled = true;
        custom.set(id, button);
      }
      grid.append(button);
    }
    status.textContent = grid.childElementCount ? 'Нажмите на выбранную реакцию, чтобы убрать её.' : 'Нет доступных реакций.';
    sheet.append(grid);
    if (custom.size) {
      const result = await td('getCustomEmojiStickers', { custom_emoji_ids: [...custom.keys()].slice(0, 200) }).catch(() => null);
      for (const sticker of result?.stickers || []) {
        const button = custom.get(sticker.full_type.custom_emoji_id);
        if (button && sticker.emoji) {
          button.textContent = sticker.emoji;
          button.disabled = false;
        }
      }
      for (const button of custom.values()) if (button.disabled) button.remove();
      if (!grid.childElementCount) status.textContent = 'Нет доступных реакций.';
    }
  }

  async function copy(m) {
    const { link } = await td('getMessageLink', {
      ...ref(m), media_timestamp: 0, checklist_task_id: 0, poll_option_id: '',
      for_album: Boolean(m.media_album_id && m.media_album_id !== '0'),
      in_message_thread: m.topic_id?.['@type'] === 'messageTopicThread'
    });
    if (!link) throw new Error('Ссылка недоступна.');
    try {
      await navigator.clipboard.writeText(link);
      ui.toast('Ссылка скопирована');
    } catch {
      const sheet = ui.sheet('Скопируйте ссылку');
      const field = ui.el('input', 'disc-input');
      field.readOnly = true;
      field.value = link;
      sheet.append(field);
      field.select();
    }
  }

  function selection(messages) {
    const from_chat_id = messages[0]?.chat_id;
    if (!from_chat_id || messages.some(m => !m?.id || m.chat_id !== from_chat_id)) {
      throw new Error('Выберите сообщения из одного чата.');
    }
    const message_ids = [...new Set(messages.map(m => m.id))].sort((a, b) => a - b);
    if (message_ids.length > 100) throw new Error('За раз можно переслать до 100 сообщений.');
    return { from_chat_id, message_ids };
  }

  async function sendTo(source, chat_id) {
    const result = await td('forwardMessages', {
      ...source, chat_id, topic_id: null, options: null, send_copy: false, remove_caption: false
    });
    const sent = result.messages.filter(m => !failed(m));
    if (sent.length !== source.message_ids.length) return `Переслано: ${sent.length} из ${source.message_ids.length}`;
    return sent.some(m => m.sending_state) ? 'Пересылка начата' : 'Переслано';
  }

  async function save(messages) {
    const source = selection(messages);
    const me = await td('getMe');
    const target = await td('createPrivateChat', { user_id: me.id, force: false });
    ui.toast(await sendTo(source, target.id));
  }

  function forwardCompose(source, chat) {
    const sheet = ui.sheet('Переслать в чат');
    sheet.append(note(`Получатель: ${chat.title} · ID ${chat.id}`));
    const input = ui.el('textarea', 'disc-input');
    input.rows = 3;
    input.placeholder = 'Добавить сообщение к пересылке (необязательно)';
    input.setAttribute('aria-label', input.placeholder);
    const actions = ui.el('div', 'disc-actions');
    const cancel = ui.button('Отмена', () => ui.close());
    const submit = ui.button('Переслать', async () => {
      if (submit.disabled || !sheet.isConnected) return;
      submit.disabled = cancel.disabled = input.disabled = true;
      const text = input.value.trim();
      let forwarded = false;
      try {
        const result = await td('forwardMessages', {
          chat_id: chat.id,
          topic_id: null,
          from_chat_id: source.from_chat_id,
          message_ids: source.message_ids,
          options: null,
          send_copy: false,
          remove_caption: false
        });
        const sent = (result.messages || []).filter(m => !failed(m));
        if (!sent.length) throw new Error('Telegram не подтвердил пересылку.');
        forwarded = true;
        if (text) {
          const reply = sent[0];
          const comment = await td('sendMessage', {
            chat_id: chat.id,
            topic_id: null,
            reply_to: {
              '@type': 'inputMessageReplyToMessage', message_id: reply.id,
              quote: null, checklist_task_id: 0, poll_option_id: ''
            },
            options: null,
            reply_markup: null,
            input_message_content: {
              '@type': 'inputMessageText',
              text: { '@type': 'formattedText', text, entities: [] },
              clear_draft: false
            }
          });
          if (failed(comment)) throw new Error(comment?.sending_state?.error?.message || 'Ошибка Telegram');
        }
        finish(sheet, text ? 'Переслано с сообщением' : 'Переслано');
      } catch (error) {
        ui.toast(forwarded
          ? `Пост переслан, но сообщение не отправлено. ${error.message}`
          : `Не удалось переслать. ${error.message}`);
      } finally {
        submit.disabled = cancel.disabled = input.disabled = false;
      }
    }, 'primary');
    actions.append(cancel, submit);
    sheet.append(input, actions);
    input.focus();
  }

  async function forward(messages) {
    const source = selection(messages);
    const sheet = ui.sheet('Переслать в чат');
    const search = ui.el('input', 'disc-input');
    search.type = 'search';
    search.placeholder = 'Поиск по чатам';
    search.setAttribute('aria-label', search.placeholder);
    const list = ui.el('div');
    sheet.append(search, list);
    let timer;

    async function show(query) {
      if (!sheet.isConnected) return;
      try {
        const { chat_ids } = query ? await td('searchChats', { query, limit: 40 })
          : await td('getChats', { chat_list: { '@type': 'chatListMain' }, limit: 40 });
        const chats = await Promise.all(chat_ids.map(id => ui.chat(id).catch(() => null)));
        if (search.value.trim() !== query || !sheet.isConnected) return;
        list.replaceChildren();
        for (const chat of chats.filter(Boolean)) {
          const row = ui.button(chat.title, () => forwardCompose(source, chat), 'row disc-chat');
          const avatar = ui.avatar(chat.title, chat.id, 36);
          ui.fillAvatar(avatar, chat.photo);
          row.prepend(avatar);
          row.append(ui.el('small', '', `ID ${chat.id}`));
          list.append(row);
        }
        if (!list.childElementCount) list.append(note('Чаты не найдены.'));
      } catch (error) {
        if (search.value.trim() === query) list.replaceChildren(note(`Не удалось найти чаты. ${error.message}`));
      }
    }

    search.addEventListener('input', () => {
      clearTimeout(timer);
      list.replaceChildren(note('Поиск…'));
      timer = setTimeout(() => show(search.value.trim()), 250);
    });
    list.append(note('Загрузка…'));
    await show('');
  }

  async function subscription(m) {
    const sheet = ui.sheet('Подписка на канал');
    const status = note('Загрузка…');
    sheet.append(status);
    let chat, group;
    try {
      chat = await ui.chat(m.chat_id);
      if (!chat.type.is_channel) {
        status.textContent = 'Это не канал.';
        return;
      }
      group = await td('getSupergroup', { supergroup_id: chat.type.supergroup_id });
    } catch (error) {
      status.textContent = `Не удалось проверить подписку. ${error.message}`;
      return;
    }
    if (!sheet.isConnected) return;
    const head = ui.el('div', 'disc-subhead');
    const avatar = ui.avatar(chat.title, chat.id, 48);
    ui.fillAvatar(avatar, chat.photo);
    head.append(avatar, ui.el('strong', '', chat.title));
    sheet.append(head);
    const membership = group.status['@type'];
    const joined = group.status.is_member ?? ['chatMemberStatusMember', 'chatMemberStatusAdministrator'].includes(membership);
    const hidden = group.is_hidden_from_chat_lists;
    status.textContent = joined ? (hidden ? 'Только в новостях' : 'В списке чатов') : 'Нет подписки';
    sheet.append(ui.el('h3', 'disc-target', chat.title));
    if (membership === 'chatMemberStatusBanned') {
      status.textContent = 'Подписка недоступна.';
      return;
    }
    const chat_id = m.chat_id;
    function option(label, hide) {
      return ui.button(label, () => confirmAction(label, chat.title, 'Подтвердить', async () => {
        const result = !joined && !hide ? await td('joinChat', { chat_id })
          : await td('toggleChatIsHiddenFromChatLists', { chat_id, is_hidden_from_chat_lists: hide });
        switch (result['@type']) {
          case 'chatJoinResultSuccess': return hide ? 'Канал добавлен в новости' : 'Канал добавлен в чаты';
          case 'chatJoinResultRequestSent': return 'Заявка на вступление отправлена';
          case 'chatJoinResultDeclined': return 'Заявка отклонена';
          default: return 'Завершите вступление в Telegram';
        }
      }), 'row');
    }
    if (!joined || !hidden) sheet.append(option('Добавить только в новости', true));
    if (!joined || hidden) sheet.append(option(joined ? 'Показать в чатах' : 'Подписаться и показать в чатах', false));
    if (joined) sheet.append(ui.button('Отписаться', () => confirmAction('Отписаться от канала?', chat.title,
      'Отписаться', async () => {
        await td('leaveChat', { chat_id });
        return 'Вы отписались от канала';
      }, true), 'row disc-danger'));
  }

  window.discussion = { comments, reactions, react, copy, save, forward, subscription };
})();
