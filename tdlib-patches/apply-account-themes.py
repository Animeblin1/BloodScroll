#!/usr/bin/env python3
"""Add the getAccountThemes TDLib method to a pinned TDLib source tree.

Real Telegram account-theme mechanism: MTProto account.getThemes(format, hash).
The server filters themes by the client format string. This patch exposes it as
the TDLib method getAccountThemes(format) -> accountThemes.

Pinned commit: 61f2c63ee8aa0020f00d1d937b3eefb47a466767
  telegram_api.tl already carries account.getThemes#7206e458, account.themes#9a3d8c6d
  and theme#a00e67d6, so no MTProto generation is needed.

Usage:
    python3 apply-account-themes.py <path-to-td-source-root>

The script performs exact string insertions with anchor assertions (each anchor
must appear exactly once). It is idempotent: if a file already carries the marker
it is skipped. Only LF line endings are written, matching upstream.

NOTE ON DISPATCH: in this commit TDLib routes td_api requests through
Requests::run_request -> downcast_call -> Requests::on_request overloads
(td/telegram/Requests.cpp / Requests.h), NOT through Td.cpp. The getGiftChatThemes
sample handler lives in Requests.cpp. This patch therefore edits Requests.* for
the request entry point and format validation, and ThemeManager.* for the query
and conversion. Td.h / Td.cpp need no change.
"""

import sys
from pathlib import Path

# --- td_api.tl: public contract (FIXED, do not change) ----------------------

TL_TYPES_ANCHOR = (
    "giftChatThemes themes:vector<giftChatTheme> next_offset:string = GiftChatThemes;"
)
TL_TYPES_ADD = """

//@description Describes a Telegram account theme
//@id Unique theme identifier
//@access_hash Theme access hash
//@slug Theme slug
//@title Theme title
//@document The file with the theme description
//@settings Theme settings for the available base themes
//@emoticon Theme emoticon; may be empty
//@installs_count Number of times the theme was installed
accountTheme id:int64 access_hash:int64 slug:string title:string document:document settings:vector<themeSettings> emoticon:string installs_count:int32 = AccountTheme;

//@description Contains a list of account themes
//@themes A list of account themes
accountThemes themes:vector<accountTheme> = AccountThemes;"""

TL_METHOD_ANCHOR = "getGiftChatThemes offset:string limit:int32 = GiftChatThemes;"
TL_METHOD_ADD = """

//@description Returns the list of account themes for the given client format. The server filters themes by the format string
//@format Client format used to filter themes, for example "android", "ios", "tdesktop"; must be 1-32 characters
getAccountThemes format:string = AccountThemes;"""

TL_MARKER = "getAccountThemes format:string = AccountThemes;"

# --- ThemeManager.h: declarations -------------------------------------------

H_PUBLIC_ANCHOR = (
    "  void get_profile_share_theme_backdrops(Promise<td_api::object_ptr<td_api::profileShareThemeBackdrops>> &&promise);"
)
H_PUBLIC_ADD = (
    "  void get_account_themes(const string &format, Promise<td_api::object_ptr<td_api::accountThemes>> &&promise);\n\n"
)

H_PRIVATE_ANCHOR = (
    "  void on_get_chat_themes(Result<telegram_api::object_ptr<telegram_api::account_Themes>> result);"
)
H_PRIVATE_ADD = """

  void on_get_account_themes(Result<telegram_api::object_ptr<telegram_api::account_Themes>> result,
                             Promise<td_api::object_ptr<td_api::accountThemes>> promise);"""

H_MARKER = "void get_account_themes("

# --- ThemeManager.cpp: includes, query, implementation ----------------------

CPP_INC_DOC_ANCHOR = '#include "td/telegram/DialogManager.h"'
CPP_INC_DOC_ADD = """
#include "td/telegram/Document.h"
#include "td/telegram/DocumentsManager.h\""""

CPP_INC_PHOTO_ANCHOR = '#include "td/telegram/OptionManager.h"'
CPP_INC_PHOTO_ADD = """
#include "td/telegram/PhotoFormat.h\""""

CPP_QUERY_ANCHOR = "class GetPeerColorsQuery final : public Td::ResultHandler {"
CPP_QUERY_ADD = """class GetAccountThemesQuery final : public Td::ResultHandler {
  Promise<telegram_api::object_ptr<telegram_api::account_Themes>> promise_;

 public:
  explicit GetAccountThemesQuery(Promise<telegram_api::object_ptr<telegram_api::account_Themes>> &&promise)
      : promise_(std::move(promise)) {
  }

  void send(const string &format) {
    send_query(G()->net_query_creator().create(telegram_api::account_getThemes(format, 0)));
  }

  void on_result(BufferSlice packet) final {
    auto result_ptr = fetch_result<telegram_api::account_getThemes>(packet);
    if (result_ptr.is_error()) {
      return on_error(result_ptr.move_as_error());
    }

    promise_.set_value(result_ptr.move_as_ok());
  }

  void on_error(Status status) final {
    promise_.set_error(std::move(status));
  }
};

"""

CPP_IMPL_ANCHOR = """void ThemeManager::get_unique_gift_chat_themes(const string &offset, int32 limit,
                                               Promise<td_api::object_ptr<td_api::giftChatThemes>> &&promise) {
  TRY_STATUS_PROMISE(promise, check_limit(limit, false));
  td_->create_handler<GetUniqueGiftChatThemesQuery>(std::move(promise))->send(offset, limit);
}"""
CPP_IMPL_ADD = """

void ThemeManager::get_account_themes(const string &format,
                                      Promise<td_api::object_ptr<td_api::accountThemes>> &&promise) {
  auto request_promise = PromiseCreator::lambda(
      [actor_id = actor_id(this), promise = std::move(promise)](
          Result<telegram_api::object_ptr<telegram_api::account_Themes>> result) mutable {
        send_closure(actor_id, &ThemeManager::on_get_account_themes, std::move(result), std::move(promise));
      });

  td_->create_handler<GetAccountThemesQuery>(std::move(request_promise))->send(format);
}

void ThemeManager::on_get_account_themes(Result<telegram_api::object_ptr<telegram_api::account_Themes>> result,
                                         Promise<td_api::object_ptr<td_api::accountThemes>> promise) {
  if (result.is_error()) {
    return promise.set_error(result.move_as_error());
  }

  auto account_themes_ptr = result.move_as_ok();
  LOG(DEBUG) << "Receive " << to_string(account_themes_ptr);
  auto account_themes_result = td_api::make_object<td_api::accountThemes>();
  if (account_themes_ptr->get_id() == telegram_api::account_themesNotModified::ID) {
    return promise.set_value(std::move(account_themes_result));
  }
  CHECK(account_themes_ptr->get_id() == telegram_api::account_themes::ID);
  auto account_themes = telegram_api::move_object_as<telegram_api::account_themes>(account_themes_ptr);
  for (auto &theme : account_themes->themes_) {
    if (theme == nullptr || theme->document_ == nullptr ||
        theme->document_->get_id() != telegram_api::document::ID) {
      continue;
    }
    Document document = td_->documents_manager_->on_get_document(
        telegram_api::move_object_as<telegram_api::document>(theme->document_), DialogId(), false, false);
    if (!document.file_id.is_valid()) {
      continue;
    }
    vector<td_api::object_ptr<td_api::themeSettings>> settings;
    for (auto &theme_settings : theme->settings_) {
      ThemeSettings theme_setting(td_, std::move(theme_settings));
      if (theme_setting.is_empty()) {
        continue;
      }
      settings.push_back(theme_setting.get_theme_settings_object(td_));
    }
    account_themes_result->themes_.push_back(td_api::make_object<td_api::accountTheme>(
        theme->id_, theme->access_hash_, std::move(theme->slug_), std::move(theme->title_),
        td_->documents_manager_->get_document_object(document.file_id, PhotoFormat::Jpeg), std::move(settings),
        std::move(theme->emoticon_), theme->installs_count_));
  }

  promise.set_value(std::move(account_themes_result));
}"""

CPP_MARKER = "class GetAccountThemesQuery final"

# --- Requests.h / Requests.cpp: request entry point + format validation -----

REQ_H_ANCHOR = "  void on_request(uint64 id, td_api::getGiftChatThemes &request);"
REQ_H_ADD = """

  void on_request(uint64 id, td_api::getAccountThemes &request);"""
REQ_H_MARKER = "td_api::getAccountThemes &request"

REQ_CPP_ANCHOR = """void Requests::on_request(uint64 id, td_api::getGiftChatThemes &request) {
  CHECK_IS_USER();
  CLEAN_INPUT_STRING(request.offset_);
  CREATE_REQUEST_PROMISE();
  td_->theme_manager_->get_unique_gift_chat_themes(request.offset_, request.limit_, std::move(promise));
}"""
REQ_CPP_ADD = """

void Requests::on_request(uint64 id, td_api::getAccountThemes &request) {
  CHECK_IS_USER();
  CLEAN_INPUT_STRING(request.format_);
  if (request.format_.empty() || request.format_.size() > 32) {
    return send_error_raw(id, 400, "Invalid theme format specified");
  }
  CREATE_REQUEST_PROMISE();
  td_->theme_manager_->get_account_themes(request.format_, std::move(promise));
}"""
REQ_CPP_MARKER = "td_api::getAccountThemes &request"


def load(path: Path) -> str:
    # Read bytes and decode to preserve exact LF endings (no CRLF translation).
    return path.read_bytes().decode("utf-8")


def save(path: Path, text: str) -> None:
    path.write_bytes(text.encode("utf-8"))


def insert_after(text: str, anchor: str, addition: str, label: str) -> str:
    n = text.count(anchor)
    assert n == 1, f"[{label}] anchor must appear exactly once, found {n}: {anchor!r}"
    return text.replace(anchor, anchor + addition, 1)


def insert_before(text: str, anchor: str, addition: str, label: str) -> str:
    n = text.count(anchor)
    assert n == 1, f"[{label}] anchor must appear exactly once, found {n}: {anchor!r}"
    return text.replace(anchor, addition + anchor, 1)


def patch_file(root: Path, rel: str, marker: str, edits) -> bool:
    path = root / rel
    assert path.is_file(), f"missing source file: {path}"
    text = load(path)
    if marker in text:
        print(f"skip  {rel} (already applied)")
        return False
    for kind, anchor, addition in edits:
        label = rel
        if kind == "after":
            text = insert_after(text, anchor, addition, label)
        elif kind == "before":
            text = insert_before(text, anchor, addition, label)
        else:
            raise ValueError(f"unknown edit kind: {kind}")
    save(path, text)
    print(f"patch {rel}")
    return True


def main() -> int:
    if len(sys.argv) != 2:
        print("usage: apply-account-themes.py <path-to-td-source-root>", file=sys.stderr)
        return 2
    root = Path(sys.argv[1]).resolve()
    assert root.is_dir(), f"not a directory: {root}"

    changed = 0
    changed += patch_file(
        root, "td/generate/scheme/td_api.tl", TL_MARKER,
        [("after", TL_TYPES_ANCHOR, TL_TYPES_ADD),
         ("after", TL_METHOD_ANCHOR, TL_METHOD_ADD)],
    )
    changed += patch_file(
        root, "td/telegram/ThemeManager.h", H_MARKER,
        [("before", H_PUBLIC_ANCHOR, H_PUBLIC_ADD),
         ("after", H_PRIVATE_ANCHOR, H_PRIVATE_ADD)],
    )
    changed += patch_file(
        root, "td/telegram/ThemeManager.cpp", CPP_MARKER,
        [("after", CPP_INC_DOC_ANCHOR, CPP_INC_DOC_ADD),
         ("after", CPP_INC_PHOTO_ANCHOR, CPP_INC_PHOTO_ADD),
         ("before", CPP_QUERY_ANCHOR, CPP_QUERY_ADD),
         ("after", CPP_IMPL_ANCHOR, CPP_IMPL_ADD)],
    )
    changed += patch_file(
        root, "td/telegram/Requests.h", REQ_H_MARKER,
        [("after", REQ_H_ANCHOR, REQ_H_ADD)],
    )
    changed += patch_file(
        root, "td/telegram/Requests.cpp", REQ_CPP_MARKER,
        [("after", REQ_CPP_ANCHOR, REQ_CPP_ADD)],
    )

    print(f"done: {changed} file(s) changed")
    return 0


if __name__ == "__main__":
    sys.exit(main())
