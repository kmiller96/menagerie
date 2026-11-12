use leptos::{ev, html, prelude::*, task::spawn_local};
use serde::Serialize;
use wasm_bindgen::JsCast;
use wasm_bindgen::prelude::*;

#[wasm_bindgen(module = "/public/selection.js")]
extern "C" {
    #[wasm_bindgen(catch)]
    fn watch_selection(callback: &js_sys::Function) -> Result<js_sys::Function, JsValue>;
    fn resize_composer(textarea: &JsValue);
}

#[wasm_bindgen]
extern "C" {
    #[wasm_bindgen(catch, js_namespace = ["window", "__TAURI__", "core"])]
    async fn invoke(cmd: &str, args: JsValue) -> Result<JsValue, JsValue>;
}

#[derive(Clone, Serialize)]
struct ChatMessage {
    role: &'static str,
    content: String,
}

#[derive(Serialize)]
struct ChatArgs {
    history: Vec<ChatMessage>,
}

#[derive(Serialize)]
struct TranslateArgs {
    text: String,
}

async fn fetch_reply(history: Vec<ChatMessage>) -> Result<String, String> {
    if js_sys::Reflect::get(&js_sys::global(), &JsValue::from_str("__TAURI__"))
        .unwrap_or(JsValue::UNDEFINED)
        .is_undefined()
    {
        return Err(
            "Open the desktop app with cargo tauri dev to chat. The browser preview is UI only."
                .into(),
        );
    }
    let args = serde_wasm_bindgen::to_value(&ChatArgs { history })
        .map_err(|_| "Could not prepare the message.".to_string())?;
    invoke("chat", args)
        .await
        .map_err(|error| {
            error
                .as_string()
                .unwrap_or_else(|| "Could not get a reply. Please retry.".into())
        })?
        .as_string()
        .ok_or_else(|| "Received an invalid reply.".into())
}

async fn translate(text: String) -> Result<String, String> {
    if js_sys::Reflect::get(&js_sys::global(), &JsValue::from_str("__TAURI__"))
        .unwrap_or(JsValue::UNDEFINED)
        .is_undefined()
    {
        return Err(
            "Translation is available in the desktop app only. Open it with cargo tauri dev."
                .into(),
        );
    }
    let args = serde_wasm_bindgen::to_value(&TranslateArgs { text })
        .map_err(|_| "Could not prepare the translation.".to_string())?;
    invoke("translate", args)
        .await
        .map_err(|error| {
            error
                .as_string()
                .unwrap_or_else(|| "Couldn't translate. Try again.".into())
        })?
        .as_string()
        .ok_or_else(|| "Received an invalid translation.".into())
}

fn start_translation(
    text: String,
    translation: RwSignal<Option<Result<String, String>>>,
    translating: RwSignal<bool>,
    request_id: RwSignal<u64>,
) {
    if text.chars().count() > 5_000 {
        translation.set(Some(Err("Select up to 5,000 characters.".into())));
        return;
    }
    translating.set(true);
    translation.set(None);
    request_id.update(|value| *value = value.wrapping_add(1));
    let this_id = request_id.get_untracked();
    spawn_local(async move {
        let result = translate(text).await;
        if request_id.get_untracked() == this_id {
            translation.set(Some(result));
            translating.set(false);
        }
    });
}

#[component]
pub fn App() -> impl IntoView {
    let messages = RwSignal::new(Vec::<ChatMessage>::new());
    let draft = RwSignal::new(String::new());
    let pending = RwSignal::new(false);
    let chat_generation = RwSignal::new(0u64);
    let error = RwSignal::new(None::<String>);
    let log = NodeRef::<html::Section>::new();
    let input = NodeRef::<html::Textarea>::new();
    let selection = RwSignal::new(None::<(String, f64, f64, u32)>);
    let translation = RwSignal::new(None::<Result<String, String>>);
    let translating = RwSignal::new(false);
    let request_id = RwSignal::new(0u64);

    let selection_callback = Closure::<dyn FnMut(JsValue, f64, f64, u32)>::new(
        move |text: JsValue, left: f64, top: f64, id: u32| {
            if let Some(text) = text.as_string() {
                let is_new = selection.with_untracked(|current| {
                    current
                        .as_ref()
                        .is_none_or(|(_, _, _, current_id)| *current_id != id)
                });
                if is_new {
                    request_id.update(|value| *value = value.wrapping_add(1));
                    translation.set(None);
                    translating.set(false);
                }
                let changed = selection.with_untracked(|current| {
                    current.as_ref().is_none_or(
                        |(current_text, current_left, current_top, current_id)| {
                            current_text != &text
                                || *current_left != left
                                || *current_top != top
                                || *current_id != id
                        },
                    )
                });
                if changed {
                    selection.set(Some((text, left, top, id)));
                }
            } else {
                request_id.update(|value| *value = value.wrapping_add(1));
                selection.set(None);
                translation.set(None);
                translating.set(false);
            }
        },
    );
    let cleanup = watch_selection(selection_callback.as_ref().unchecked_ref());
    let selection_callback = StoredValue::new_local(Some(selection_callback));
    on_cleanup(move || {
        if let Ok(cleanup) = cleanup {
            let _ = cleanup.call0(&JsValue::UNDEFINED);
        }
        selection_callback.update_value(|callback| *callback = None);
    });

    Effect::new(move |_| {
        messages.track();
        pending.track();
        error.track();
        request_animation_frame(move || {
            if let Some(log) = log.get() {
                log.set_scroll_top(log.scroll_height());
            }
        });
    });

    let request_reply = move || {
        if pending.get_untracked() {
            return;
        }
        pending.set(true);
        error.set(None);
        let history = messages.get_untracked();
        let generation = chat_generation.get_untracked();
        spawn_local(async move {
            let reply = fetch_reply(history).await;
            if chat_generation.get_untracked() != generation {
                return;
            }
            match reply {
                Ok(content) => messages.update(|messages| {
                    messages.push(ChatMessage {
                        role: "assistant",
                        content,
                    })
                }),
                Err(message) => error.set(Some(message)),
            }
            pending.set(false);
            if let Some(input) = input.get() {
                let _ = input.focus();
            }
        });
    };

    let send = move || {
        let content = draft.get_untracked().trim().to_string();
        if content.is_empty() || pending.get_untracked() || error.get_untracked().is_some() {
            return;
        }
        if content.chars().count() > 5_000 {
            return;
        }
        messages.update(|messages| {
            messages.push(ChatMessage {
                role: "user",
                content,
            })
        });
        draft.set(String::new());
        if let Some(input) = input.get() {
            let input = input.unchecked_into::<JsValue>();
            request_animation_frame(move || resize_composer(&input));
        }
        request_reply();
    };

    view! {
        <main class="flex h-dvh flex-col bg-base-200 text-base-content">
            <header class="border-b border-base-300 bg-base-100 px-4 py-4 sm:px-6">
                <div class="mx-auto flex max-w-3xl items-center gap-3">
                    <div class="flex h-10 w-10 items-center justify-center text-3xl" aria-hidden="true">
                        "🌍"
                    </div>
                    <div>
                        <h1 class="text-base font-semibold">"Language Chat"</h1>
                        <p class="text-xs text-base-content/60">"A little practice, a natural conversation."</p>
                    </div>
                    <button
                        type="button"
                        class="btn btn-ghost btn-square ml-auto shrink-0"
                        aria-label="Reset chat"
                        title="Reset chat"
                        on:click=move |_| {
                            chat_generation.update(|value| *value = value.wrapping_add(1));
                            request_id.update(|value| *value = value.wrapping_add(1));
                            messages.set(Vec::new());
                            draft.set(String::new());
                            pending.set(false);
                            error.set(None);
                            selection.set(None);
                            translation.set(None);
                            translating.set(false);
                            if let Some(input) = input.get() {
                                let _ = input.focus();
                                let input = input.unchecked_into::<JsValue>();
                                request_animation_frame(move || resize_composer(&input));
                            }
                        }
                    >
                        <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-rotate-ccw preview-icon" aria-hidden="true">
                            <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
                            <path d="M3 3v5h5" />
                        </svg>
                    </button>
                </div>
            </header>

            <section
                node_ref=log
                aria-label="Chat messages"
                aria-busy=move || pending.get().to_string()
                tabindex="0"
                class="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-6 sm:px-6"
            >
                <div class="mx-auto max-w-3xl space-y-4">
                    <Show when=move || messages.with(|messages| messages.is_empty())>
                        <div class="py-16 text-center">
                            <h2 class="text-lg font-medium">"On parle français ?"</h2>
                            <p class="mt-2 text-sm text-base-content/60">"Say bonjour to start a conversation."</p>
                        </div>
                    </Show>
                    {move || messages.get().into_iter().map(|message| {
                        let is_user = message.role == "user";
                        view! {
                            <div class=if is_user { "chat chat-end" } else { "chat chat-start" }>
                                <div class="chat-header mb-1 text-base-content/60">
                                    {if is_user { "You" } else { "Language partner" }}
                                </div>
                                <div data-translatable="true" class="chat-bubble max-w-[85%] whitespace-pre-wrap wrap-anywhere">{message.content}</div>
                            </div>
                        }
                    }).collect_view()}
                    <div aria-live="polite" aria-atomic="true" class="sr-only">
                        {move || if pending.get() { "Waiting for a reply…".to_string() } else {
                            messages.with(|messages| messages.last()
                                .filter(|message| message.role == "assistant")
                                .map(|message| message.content.clone()).unwrap_or_default())
                        }}
                    </div>
                    <Show when=move || pending.get()>
                        <div class="chat chat-start">
                            <div class="chat-header mb-1 text-base-content/60">"Language partner"</div>
                            <div class="chat-bubble" aria-hidden="true">
                                <span class="loading loading-dots loading-sm"></span>
                            </div>
                        </div>
                    </Show>
                    <Show when=move || error.get().is_some()>
                        <div class="alert" role="alert">
                            <span class="min-w-0 wrap-anywhere">{move || error.get().unwrap_or_default()}</span>
                            <button type="button" class="btn btn-sm" on:click=move |_| request_reply()>
                                "Retry"
                            </button>
                        </div>
                    </Show>
                </div>
            </section>

            <footer class="px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] sm:px-6">
                <form
                    on:submit=move |event: ev::SubmitEvent| {
                        event.prevent_default();
                        send();
                    }
                    class="mx-auto flex max-w-3xl items-end gap-3 rounded-box border border-base-300 bg-base-100 p-3 shadow-lg focus-within:ring-2 focus-within:ring-base-content/20"
                >
                    <label for="message" class="sr-only">"Your message"</label>
                    <textarea
                        node_ref=input
                        id="message"
                        name="message"
                        rows="1"
                        maxlength="5000"
                        prop:value=move || draft.get()
                        on:keydown=move |event: ev::KeyboardEvent| {
                            if event.key() == "Enter" && !event.shift_key() && !event.is_composing() {
                                event.prevent_default();
                                send();
                            }
                        }
                        on:input=move |event| {
                            draft.set(event_target_value(&event));
                            if let Some(input) = input.get() {
                                let input = input.unchecked_into::<JsValue>();
                                resize_composer(&input);
                            }
                        }
                        placeholder="Type a message…"
                        aria-describedby="composer-hint"
                        class="textarea min-h-12 max-h-40 w-full flex-1 resize-none overflow-y-auto border-0 bg-transparent text-base shadow-none focus:outline-none"
                    ></textarea>
                    <button
                        type="submit"
                        class="btn h-12"
                        disabled=move || draft.get().trim().is_empty() || pending.get() || error.get().is_some()
                    >
                        {move || if pending.get() { "Sending…" } else { "Send" }}
                    </button>
                </form>
                <p id="composer-hint" class="mx-auto mt-2 max-w-3xl text-center text-xs text-base-content/50">
                    "Enter to send · Shift+Enter for a new line"
                </p>
            </footer>
            <Show when=move || selection.with(|selected| selected.is_some()) fallback=|| ()>
                <div
                    id="translation-popup"
                    class="dropdown dropdown-open fixed z-50 w-80 max-w-[calc(100vw-1rem)]"
                    style:left=move || selection.with(|selected| selected.as_ref().map(|(_, left, _, _)| format!("{left}px")).unwrap_or_default())
                    style:top=move || selection.with(|selected| selected.as_ref().map(|(_, _, top, _)| format!("{top}px")).unwrap_or_default())
                    on:pointerdown=move |event: ev::PointerEvent| event.stop_propagation()
                >
                    <div role="dialog" aria-label="Translate selected text" class="dropdown-content relative! max-h-[calc(100dvh-1rem)] overflow-y-auto rounded-box border border-base-300 bg-base-100 p-2 text-base-content shadow-lg">
                        <button type="button" class="btn btn-sm w-full" disabled=move || translating.get()
                            on:pointerdown=move |event: ev::PointerEvent| event.prevent_default()
                            on:click=move |_| {
                            if let Some((text, _, _, _)) = selection.get_untracked() {
                                start_translation(text, translation, translating, request_id);
                            }
                        }>{move || if translating.get() { "Translating…" } else if translation.with(|result| result.as_ref().is_some_and(Result::is_err)) { "Retry" } else { "Translate" }}</button>
                        <div aria-live="polite" aria-busy=move || translating.get().to_string()>{move || translation.get().map(|result| match result {
                            Ok(text) => view! { <p lang="en" class="px-2 pt-2 text-sm whitespace-pre-wrap wrap-anywhere">{text}</p> }.into_any(),
                            Err(error) => view! { <p role="alert" class="px-2 pt-2 text-sm text-error">{error}</p> }.into_any()
                        })}</div>
                    </div>
                </div>
            </Show>
        </main>
    }
}
