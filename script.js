// =====================================================
// Hibi Note の動き
//
// 考え方：
//   ① データ（予定・ToDo・達成記録・日記）を、日付ごとに "data" に持つ
//   ② データが変わったら、ブラウザに保存する（localStorage）
//   ③ 保存したあと、画面を "data" の中身で描き直す（renderAll）
// 画面を直接いじるのではなく、データを変えて描き直す方式です。
// =====================================================

// ===== 1. 日付のあつかい =====

// 日付を "2026-12-21" の形の文字にする（保存するときの目印）
function toDateKey(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return y + "-" + m + "-" + d;
}

// "2026-12-21" を "2026年12月21日（月）" の形にする（画面に出す文字）
function formatDateKey(key) {
  const parts = key.split("-");
  const date = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
  const weekdays = ["日", "月", "火", "水", "木", "金", "土"];
  return parts[0] + "年" + Number(parts[1]) + "月" + Number(parts[2]) + "日（" + weekdays[date.getDay()] + "）";
}

// 日付を、指定した日数だけ進める（戻すときはマイナス）
function shiftDateKey(key, days) {
  const parts = key.split("-");
  const date = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]) + days);
  return toDateKey(date);
}

// "2026-12-21" を "12月21日" の形にする
function formatShortDateKey(key) {
  const parts = key.split("-");
  return Number(parts[1]) + "月" + Number(parts[2]) + "日";
}

// 予定の時刻・ToDoの期限を、画面に出す文字にする（どちらもなければ、空の文字）
//   "09:30" → "9時30分～"　／　"2026-12-31" → "12月31日期限"（年は出さない）
function formatWhen(item) {
  if (item.time) {
    const parts = item.time.split(":");
    return Number(parts[0]) + "時" + parts[1] + "分～";
  }
  if (item.due) {
    return formatShortDateKey(item.due) + "期限";
  }
  return "";
}

// 時刻・期限の表示の部品を作る（なければ null）
function createWhen(item) {
  const text = formatWhen(item);
  if (!text) {
    return null;
  }
  const span = document.createElement("span");
  span.className = "when";
  span.textContent = text;
  return span;
}

let todayKey = toDateKey(new Date()); // 今日
let currentDate = todayKey;            // 今、画面に出している日付

// ===== 2. データの保存と読み込み =====

// ブラウザに保存するときの名前
//   ログインなし（設定前）のとき : "hibi-note-data"
//   ログインしているとき         : "hibi-note-data:ユーザーの目印"（ユーザーごとに分ける）
const LEGACY_KEY = "hibi-note-data";
let storageKey = LEGACY_KEY;

// 1日ぶんの、空のデータ
//   schedule     : 予定   [{ id, text, done, time, originId, carriedFrom }]
//   todo         : ToDo   [{ id, text, done, due, originId, carriedFrom }]
//                  （time は始まる時刻 "09:30"、due は期限の日付 "2026-12-31"。入力したときだけ入る）
//                  （originId と carriedFrom は、前の日の未完了から作ったコピーにだけ入る。
//                    originId＝元の行の目印、carriedFrom＝最初に入力した日）
//   achievements : 手動で書いた達成記録 [{ id, text }]
//   diary        : 日記の本文（「保存」を押した文字）
//   diaryDraft   : 日記の一時保存（書いている途中の文字。なければ null）
//   answers      : 「質問に答える日記」の答え [答え1, 答え2, 答え3]（「保存」を押した文字。なければ、項目なし）
//   answersDraft : その一時保存（なければ、項目なし）
//   diaryAt / answersAt : 日記を最後に書いた時刻（削除より後に書いたものは、消さないために使う）
function emptyDay() {
  return { schedule: [], todo: [], achievements: [], diary: "", diaryDraft: null };
}

// 1日ぶんのデータが空かどうか
function isEmptyDay(day) {
  return day.schedule.length === 0 && day.todo.length === 0 && day.achievements.length === 0 &&
    day.diary === "" && day.diaryDraft === null && !day.answers && !day.answersDraft;
}

// ホーム画面に出せるカード（並び順も、この順）
const CARD_IDS = ["schedule", "todo", "diary", "achievement"];

// 「質問に答える日記」の質問（index.html のカードの質問と、そろえる）
const DIARY_QUESTIONS = ["・今日は何をした？", "・今日うれしかったことは？", "・明日やりたいことは？"];

// 保存されたデータを読み込む（なければ、空のデータから始める）
//   rawData : 保存されていた文字（JSON）。ブラウザの保存場所から取り出したもの
//   ※ 古い形（日付ごとに分ける前）のデータも、ここで今の形に直す
function parseData(rawData) {
  try {
    const saved = typeof rawData === "string" ? JSON.parse(rawData) : rawData;

    // 新しい形：日付ごとに分けて保存されている
    if (saved && saved.days && typeof saved.days === "object") {
      // 削除したものの記録がない古いデータには、空の記録を入れておく
      if (!Array.isArray(saved.dropped)) {
        saved.dropped = [];
      }
      // 表示するカードの記録がないときは、何も選んでいない状態にする
      if (!Array.isArray(saved.cards)) {
        saved.cards = [];
      }
      if (!Array.isArray(saved.erased)) {
        saved.erased = [];
      }
      // 日記の形式の記録がないときは、自由に書ける日記
      if (saved.diaryType !== "qa") {
        saved.diaryType = "free";
      }
      return saved;
    }

    // 古い形：日付に分ける前のデータ → 今日のデータとして引き継ぐ
    if (saved && Array.isArray(saved.schedule) && Array.isArray(saved.todo) && Array.isArray(saved.achievements)) {
      const day = emptyDay();
      day.schedule = saved.schedule;
      day.todo = saved.todo;
      day.achievements = saved.achievements;
      day.diary = typeof saved.diary === "string" ? saved.diary : "";
      day.diaryDraft = typeof saved.diaryDraft === "string" ? saved.diaryDraft : null;

      const days = {};
      days[todayKey] = day;
      return { days: days, dropped: [], erased: [], cards: [], diaryType: "free" };
    }
  } catch (error) {
    // 保存データが壊れていた場合は、空から始める
  }
  return { days: {}, dropped: [], erased: [], cards: [], diaryType: "free" };
}

// 今のデータを保存する（空の日は保存しない）
//   ・このブラウザに保存する
//   ・ログインしているときは、Supabase（サーバー）にも送る
function saveData() {
  Object.keys(data.days).forEach(function (key) {
    if (isEmptyDay(data.days[key])) {
      delete data.days[key];
    }
  });
  // ログイン前（設定済みなのにログインしていない間）は、どこにも保存しない
  if (configured && !currentUser) {
    return;
  }
  localStorage.setItem(storageKey, JSON.stringify(data));
  scheduleRemoteSave();
}

// データの中身を、まるごと入れ替える（ログイン時や、ほかの端末の変更を取り込むとき）
function setData(newData) {
  data.days = newData.days;
  data.dropped = newData.dropped;
  data.erased = newData.erased || [];
  data.cards = newData.cards || [];
  data.diaryType = newData.diaryType || "free";
}

// 行ごとの目印（id）を作る
function createId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

// データ本体： { days: { "2026-12-21": 1日ぶんのデータ, ... }, dropped: [削除された予定・ToDoの目印, ...],
//               erased: [完全に消した予定・ToDo・達成記録の目印（文字は残さない）],
//               cards: [ホーム画面に表示するカード（設定画面で選んだもの）],
//               diaryType: 日記の形式（"free" 自由に書ける／"qa" 質問に答える） }
// （中身は、ログイン後やページを開いたときに setData で入れる）
const data = { days: {}, dropped: [], erased: [], cards: [], diaryType: "free" };

// ----- 削除したものを、完全に消す -----
//   消すのは文字などの中身すべて。残すのは、意味のない目印（id）だけ
//   （ほかの端末の古いデータから、復活しないようにするため）

// まだサーバーに届いていない削除の目印を、この端末に覚えておく名前
function pendingEraseKey() {
  return "hibi-note-erase:" + (currentUser ? currentUser.id : "");
}

function pendingErases() {
  try {
    return JSON.parse(localStorage.getItem(pendingEraseKey())) || [];
  } catch (error) {
    return [];
  }
}

// 日記の削除の目印は "diary|日付|形式|削除した時刻"
//   その時刻より前に書いた内容だけを消す（削除のあとに書き直したものは残す）
function purgeDiary(mark) {
  const parts = mark.split("|");
  const day = data.days[parts[1]];
  const isQa = parts[2] === "qa";
  if (!day || ((isQa ? day.answersAt : day.diaryAt) || 0) > Number(parts[3])) {
    return false;
  }
  if (isQa) {
    const had = Boolean(day.answers || day.answersDraft);
    delete day.answers;
    delete day.answersDraft;
    delete day.answersAt;
    return had;
  }
  const had = day.diary !== "" || Boolean(day.diaryDraft);
  day.diary = "";
  day.diaryDraft = null;
  delete day.diaryAt;
  return had;
}

// ids を「消したもの」に加えて、すべての日から取り除く（何か取り除いたら true）
//   以前に削除した予定・ToDo（dropped）の残りも、ここで一緒に消す
function purgeErased(ids) {
  ids.forEach(function (id) {
    if (data.erased.indexOf(id) === -1) {
      data.erased.push(id);
    }
  });

  let changed = false;
  Object.keys(data.days).forEach(function (key) {
    const day = data.days[key];
    ["schedule", "todo", "achievements"].forEach(function (listName) {
      const kept = day[listName].filter(function (item) {
        return data.erased.indexOf(originOf(item)) === -1 && data.dropped.indexOf(originOf(item)) === -1;
      });
      if (kept.length !== day[listName].length) {
        day[listName] = kept;
        changed = true;
      }
    });
  });
  data.erased.forEach(function (mark) {
    if (mark.indexOf("diary|") === 0 && purgeDiary(mark)) {
      changed = true;
    }
  });
  return changed;
}

// 「削除」ボタンの処理：すべての日から消して、すぐにサーバーへも送る
function eraseItem(id) {
  if (currentUser) {
    localStorage.setItem(pendingEraseKey(), JSON.stringify(pendingErases().concat(id)));
  }
  purgeErased([id]);
  saveData();   // この端末の控えは、ここで上書きされる
  pushRemote(); // 閉じられる前に送る
  renderAll();
  renderCalendar();
  renderLists();
}

// 予定・ToDo の「同じもの」を見分ける目印
//   最初に入力した行の id が目印。翌日以降のコピーにも同じ目印（originId）を持たせる
function originOf(item) {
  return item.originId || item.id;
}

// 同じ予定・ToDo（originId が同じもの）を、すべての日でまとめて、完了／未完了にする
//   ・過去の日に入力して持ち越してきたコピーも、元の行も、同時に切り替える
//   ・doneOn : 完了にした日。達成記録は、この日にだけ載せる
function setDoneForOrigin(origin, done, doneKey) {
  Object.keys(data.days).forEach(function (key) {
    ["schedule", "todo"].forEach(function (listName) {
      data.days[key][listName].forEach(function (item) {
        if (originOf(item) === origin) {
          item.done = done;
          if (done) {
            item.doneOn = doneKey;
          } else {
            delete item.doneOn;
          }
        }
      });
    });
  });
}

// どこかの日で完了しているのに、ほかの日では未完了のまま、というものがあれば、そろえる
//   （これまでのデータや、ほかの端末から来たデータの整理用）。何か直したら true
function syncCompletion() {
  const lastDone = {};
  Object.keys(data.days).sort().forEach(function (key) {
    ["schedule", "todo"].forEach(function (listName) {
      data.days[key][listName].forEach(function (item) {
        if (item.done) {
          lastDone[originOf(item)] = item.doneOn || key;
        }
      });
    });
  });

  let changed = false;
  Object.keys(data.days).forEach(function (key) {
    ["schedule", "todo"].forEach(function (listName) {
      data.days[key][listName].forEach(function (item) {
        const doneKey = lastDone[originOf(item)];
        if (!item.done && doneKey) {
          item.done = true;
          item.doneOn = doneKey;
          changed = true;
        }
      });
    });
  });
  return changed;
}

// 未完了の予定・ToDo を、1日ごとに次の日へ持ち越す（やり残し防止）
//   ・前の日が未完了なら、次の日の未完了にも同じものを出す（コピー）
//   ・次の日も未完了なら、さらにその次の日へ。これを1日ずつ繰り返す
//   ・次の日の分は、その日になってから（午前0時を過ぎてから）作る。
//     今日のうちに「次の日 ▶」で明日を見ても、まだ出ない
//   ・入力した日（前の日）の未完了は、そのまま残す
//   ・完了にしたら、そのあとの日には出さない。削除したものも出さない
//   ・何度実行しても、同じものを二重に作らない
function carryOverUnfinished() {
  const keys = Object.keys(data.days).sort();
  if (keys.length === 0) {
    return;
  }

  // どの日まで作るか：今日まで（明日以降は、その日になってから）
  const limit = todayKey;

  let changed = syncCompletion();
  let key = keys[0]; // いちばん古い日から、1日ずつ見ていく

  while (key < limit) {
    const from = data.days[key];
    const nextKey = shiftDateKey(key, 1);

    // 今日以降の日では、前の日が未完了でなくなったもの（完了・削除）のコピーを取り除く
    // （昨日より前の日は、「その日に未完了だった」記録として残すので触らない）
    const nextDay = data.days[nextKey];
    if (nextDay && nextKey >= todayKey) {
      ["schedule", "todo"].forEach(function (listName) {
        const kept = nextDay[listName].filter(function (item) {
          if (!item.carriedFrom || item.done) {
            return true; // その日に入力したもの・完了済は残す
          }
          const stillOpen = from && data.dropped.indexOf(originOf(item)) === -1 &&
            from[listName].some(function (other) {
              return !other.done && originOf(other) === originOf(item);
            });
          return stillOpen;
        });
        if (kept.length !== nextDay[listName].length) {
          nextDay[listName] = kept;
          changed = true;
        }
      });
    }

    if (from) {
      ["schedule", "todo"].forEach(function (listName) {
        const carried = [];

        from[listName].forEach(function (item) {
          if (item.done || data.dropped.indexOf(originOf(item)) !== -1) {
            return; // 完了済・削除済は、次の日に出さない
          }

          // 次の日に、すでに同じものがあれば、作らない
          const next = data.days[nextKey];
          const exists = next && next[listName].some(function (other) {
            return originOf(other) === originOf(item);
          });
          if (exists) {
            return;
          }

          const copy = {
            id: createId(),
            originId: originOf(item),
            text: item.text,
            done: false,
            carriedFrom: item.carriedFrom || key // 最初に入力した日
          };
          // 時刻・期限も引き継ぐ
          if (item.time) {
            copy.time = item.time;
          }
          if (item.due) {
            copy.due = item.due;
          }
          carried.push(copy);
        });

        // 次の日の一覧の先頭に並べる
        if (carried.length > 0) {
          if (!data.days[nextKey]) {
            data.days[nextKey] = emptyDay();
          }
          data.days[nextKey][listName] = carried.concat(data.days[nextKey][listName]);
          changed = true;
        }
      });
    }

    key = nextKey;
  }

  // 明日以降にある、前の日から続くコピー（未完了）は取り除く
  // （以前の動きで先に作られたものの片付け。完了済や、その日に入力したものは残す）
  keys.forEach(function (dayKey) {
    if (dayKey <= limit) {
      return;
    }
    const day = data.days[dayKey];
    ["schedule", "todo"].forEach(function (listName) {
      const kept = day[listName].filter(function (item) {
        return !item.carriedFrom || item.done;
      });
      if (kept.length !== day[listName].length) {
        day[listName] = kept;
        changed = true;
      }
    });
  });

  if (changed) {
    saveData();
  }
}

// 今出している日のデータを返す（まだなければ、空のデータを作る）
function getDay() {
  if (!data.days[currentDate]) {
    data.days[currentDate] = emptyDay();
  }
  return data.days[currentDate];
}

// ===== 3. HTMLの部品 =====

const scheduleList = document.getElementById("schedule-list");
const scheduleDoneList = document.getElementById("schedule-done-list");
const todoList = document.getElementById("todo-list");
const todoDoneList = document.getElementById("todo-done-list");
const achievementList = document.getElementById("achievement-list");

// ===== 4. 画面を描く =====

// 予定／ToDo の一覧を描く
//   key : "schedule" か "todo"
function renderChecklist(key, listEl, doneListEl) {
  listEl.replaceChildren();
  doneListEl.replaceChildren();

  getDay()[key].forEach(function (item) {
    const li = document.createElement("li");

    // チェックボックス：チェックすると完了済へ、外すと未完了へ
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.checked = item.done;
    checkbox.addEventListener("change", function () {
      // 同じ予定・ToDoは、ほかの日（過去の日を含む）でも、まとめて切り替える
      setDoneForOrigin(originOf(item), checkbox.checked, currentDate);
      saveData();
      renderAll();
    });

    // 文字
    const label = document.createElement("span");
    label.textContent = item.text;

    // 削除ボタン
    const deleteButton = document.createElement("button");
    deleteButton.type = "button";
    deleteButton.textContent = "削除";
    deleteButton.addEventListener("click", function () {
      // 持ち越した分も含めて、すべての日から完全に消す
      eraseItem(originOf(item));
    });

    // 文字・時刻（期限）・持ち越しの印は、ひとまとめにする（長いときは折り返す）
    const body = document.createElement("div");
    body.className = "item-body";
    body.appendChild(label);
    const when = createWhen(item);
    if (when) {
      body.appendChild(when);
    }

    li.appendChild(checkbox);
    li.appendChild(body);

    // 持ち越してきたものには、元の日付を小さく表示する
    if (item.carriedFrom) {
      const carried = document.createElement("span");
      carried.className = "carried";
      carried.textContent = "（" + formatShortDateKey(item.carriedFrom) + "未完了）";
      body.appendChild(carried);
    }

    li.appendChild(deleteButton);

    // 完了していれば「完了済」、していなければ「未完了」の一覧へ
    (item.done ? doneListEl : listEl).appendChild(li);
  });
}

// 完了した予定・ToDoが、その日の達成記録に載るか
//   完了していて、完了にした日のものだけ載せる（過去の日のコピーには載せない）
function isAchievement(item, dayKey) {
  return item.done && (!item.doneOn || item.doneOn === dayKey);
}

// 達成記録を描く
//   ・完了した ToDo／予定 → 自動で載る。「元に戻す」ボタン付き
//   ・手動で書いたもの     → 「削除」ボタン付き
function renderAchievements() {
  achievementList.replaceChildren();
  const day = getDay();

  // 完了した ToDo／予定
  [["todo", "ToDo"], ["schedule", "予定"]].forEach(function (pair) {
    const key = pair[0];
    const sourceName = pair[1];

    day[key].forEach(function (item) {
      // 完了していて、完了にした日のものだけ載せる（過去の日のコピーには載せない）
      if (!isAchievement(item, currentDate)) {
        return;
      }

      const li = document.createElement("li");

      const label = document.createElement("span");
      label.textContent = item.text + "（" + sourceName + "から）";

      // 「元に戻す」：完了を取り消して、未完了に戻す
      const undoButton = document.createElement("button");
      undoButton.type = "button";
      undoButton.textContent = "元に戻す";
      undoButton.addEventListener("click", function () {
        setDoneForOrigin(originOf(item), false);
        saveData();
        renderAll();
      });

      li.appendChild(label);
      li.appendChild(undoButton);
      achievementList.appendChild(li);
    });
  });

  // 手動で書いた達成記録
  day.achievements.forEach(function (item) {
    const li = document.createElement("li");

    const label = document.createElement("span");
    label.textContent = item.text;

    const deleteButton = document.createElement("button");
    deleteButton.type = "button";
    deleteButton.textContent = "削除";
    deleteButton.addEventListener("click", function () {
      eraseItem(item.id);
    });

    li.appendChild(label);
    li.appendChild(deleteButton);
    achievementList.appendChild(li);
  });
}

// 画面全体を、今のデータで描き直す
function renderAll() {
  // 画面を描く前に、翌日以降の未完了を最新の状態にそろえる
  // （完了・削除・元に戻す・日付の切り替えのたびに、ここを通る）
  carryOverUnfinished();

  renderChecklist("schedule", scheduleList, scheduleDoneList);
  renderChecklist("todo", todoList, todoDoneList);
  renderAchievements();
}

// ===== 5. 追加フォーム =====

// 選んだ値は、画面に出ない欄に持ち、ボタンに表示する
const scheduleTimeInput = document.getElementById("schedule-time"); // "09:30"
const todoDueInput = document.getElementById("todo-due");           // "2026-12-31"
const scheduleTimeButton = document.getElementById("schedule-time-button");
const todoDueButton = document.getElementById("todo-due-button");

// ボタンの表示を、選んだ値に合わせる（期限は年を出さない）
function showWhenButtons() {
  const parts = todoDueInput.value.split("-");
  scheduleTimeButton.textContent = scheduleTimeInput.value || "--:--";
  todoDueButton.textContent = todoDueInput.value ? Number(parts[1]) + "/" + Number(parts[2]) : "月/日";
}

// 時刻・期限の欄を空にする
function clearWhenInputs() {
  scheduleTimeInput.value = "";
  todoDueInput.value = "";
  showWhenButtons();
}

// ----- 時刻・期限を選ぶ画面 -----
//   削除       : 選んだ値を消して閉じる
//   キャンセル : 何も変えずに閉じる
//   OK         : 画面で選んだ値を入れて閉じる
const picker = document.getElementById("picker");
const pickerTitle = document.getElementById("picker-title");
const pickerBody = document.getElementById("picker-body");
const pickerOk = document.getElementById("picker-ok");
let pickerInput = null; // 値を入れる欄
let pickerValue = "";   // 画面で選んでいる途中の値

// 画面の中の、押して選ぶマス
function createCell(text, selected, onClick) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = selected ? "cell selected" : "cell";
  button.textContent = text;
  button.setAttribute("aria-pressed", String(selected));
  button.addEventListener("click", onClick);
  return button;
}

function createGrid(columns) {
  const grid = document.createElement("div");
  grid.className = "picker-grid";
  grid.style.gridTemplateColumns = "repeat(" + columns + ", 1fr)";
  return grid;
}

function createPickerLabel(text) {
  const p = document.createElement("p");
  p.className = "picker-label";
  p.textContent = text;
  return p;
}

// パソコン（マウスを使う端末）かどうか
function isPc() {
  return window.matchMedia("(pointer: fine)").matches;
}

// パソコンの時刻：「時」と「分」の縦の列をスクロールして選ぶ（分は1分きざみ）
function renderTimeColumns() {
  const pad = function (n) { return String(n).padStart(2, "0"); };
  const box = document.createElement("div");
  box.className = "time-columns";

  // part : 0＝時、1＝分
  [["時", 24, 0], ["分", 60, 1]].forEach(function (setting) {
    const name = setting[0];
    const count = setting[1];
    const part = setting[2];

    const column = document.createElement("div");
    column.className = "time-column";

    for (let n = 0; n < count; n++) {
      const selected = pickerValue !== "" && pickerValue.split(":")[part] === pad(n);
      column.appendChild(createCell(pad(n), selected, function () {
        // 片方だけ選んだときは、もう片方は "00"
        const parts = pickerValue ? pickerValue.split(":") : ["00", "00"];
        parts[part] = pad(n);
        pickerValue = parts.join(":");
        markSelectedTime(box);
      }));
    }

    const wrap = document.createElement("div");
    wrap.append(createPickerLabel(name), column);
    box.appendChild(wrap);
  });

  pickerBody.replaceChildren(box);
  pickerOk.disabled = !pickerValue;
}

// 選んでいる時と分に色を付ける（スクロールの位置が戻らないように、描き直さない）
function markSelectedTime(box) {
  const parts = pickerValue.split(":");
  box.querySelectorAll(".time-column").forEach(function (column, part) {
    Array.from(column.children).forEach(function (cell) {
      const selected = cell.textContent === parts[part];
      cell.classList.toggle("selected", selected);
      cell.setAttribute("aria-pressed", String(selected));
    });
  });
  pickerOk.disabled = false;
}

// スマホの時刻：時と分の一覧（分は5分きざみ）
function renderTimePicker() {
  const parts = pickerValue ? pickerValue.split(":") : ["", ""];
  const pad = function (n) { return String(n).padStart(2, "0"); };

  const hours = createGrid(6);
  for (let h = 0; h < 24; h++) {
    hours.appendChild(createCell(String(h), parts[0] === pad(h), function () {
      pickerValue = pad(h) + ":" + (parts[1] || "00");
      renderTimePicker();
    }));
  }

  const minutes = createGrid(6);
  for (let m = 0; m < 60; m += 5) {
    const cell = createCell(pad(m), parts[1] === pad(m), function () {
      pickerValue = parts[0] + ":" + pad(m);
      renderTimePicker();
    });
    cell.disabled = !parts[0]; // 分は、時を選んでから
    minutes.appendChild(cell);
  }

  pickerBody.replaceChildren(createPickerLabel("時"), hours, createPickerLabel("分"), minutes);
  pickerOk.disabled = !pickerValue;
}

// 期限：カレンダー（日曜日始まり。年は出さない）
function renderDatePicker(month) {
  const year = month.getFullYear();
  const m = month.getMonth();

  const nav = document.createElement("div");
  nav.className = "picker-month";
  const title = document.createElement("span");
  title.textContent = (m + 1) + "月";
  const prev = createCell("◀", false, function () { renderDatePicker(new Date(year, m - 1, 1)); });
  prev.setAttribute("aria-label", "前の月");
  const next = createCell("▶", false, function () { renderDatePicker(new Date(year, m + 1, 1)); });
  next.setAttribute("aria-label", "次の月");
  nav.append(prev, title, next);

  const grid = createGrid(7);
  ["日", "月", "火", "水", "木", "金", "土"].forEach(function (name) {
    const head = document.createElement("span");
    head.className = "weekday";
    head.textContent = name;
    grid.appendChild(head);
  });
  for (let i = 0; i < new Date(year, m, 1).getDay(); i++) {
    grid.appendChild(document.createElement("span"));
  }
  const lastDate = new Date(year, m + 1, 0).getDate();
  for (let d = 1; d <= lastDate; d++) {
    const key = toDateKey(new Date(year, m, d));
    const cell = createCell(String(d), pickerValue === key, function () {
      pickerValue = key;
      renderDatePicker(month);
    });
    if (key === todayKey) {
      cell.classList.add("today");
    }
    grid.appendChild(cell);
  }

  pickerBody.replaceChildren(nav, grid);
  pickerOk.disabled = !pickerValue;
}

scheduleTimeButton.addEventListener("click", function () {
  pickerInput = scheduleTimeInput;
  pickerValue = pickerInput.value;
  pickerTitle.textContent = "時刻";
  if (isPc()) {
    renderTimeColumns();
    picker.showModal();
    // 選んである時刻が、列のいちばん上に見えるようにする
    pickerBody.querySelectorAll(".time-column").forEach(function (column) {
      const cell = column.querySelector(".selected");
      column.scrollTop = cell ? cell.offsetTop - column.offsetTop : 0;
    });
  } else {
    renderTimePicker();
    picker.showModal();
  }
});

todoDueButton.addEventListener("click", function () {
  pickerInput = todoDueInput;
  pickerValue = pickerInput.value;
  pickerTitle.textContent = "期限";
  // 選んである月（なければ、見ている日の月）から開く
  const parts = (pickerValue || currentDate).split("-");
  renderDatePicker(new Date(Number(parts[0]), Number(parts[1]) - 1, 1));
  picker.showModal();
});

function closePicker(newValue) {
  if (newValue !== undefined) {
    pickerInput.value = newValue;
    showWhenButtons();
  }
  picker.close();
}

document.getElementById("picker-delete").addEventListener("click", function () { closePicker(""); });
document.getElementById("picker-cancel").addEventListener("click", function () { closePicker(); });
pickerOk.addEventListener("click", function () { closePicker(pickerValue); });
// 画面の外（暗い部分）を押したら、キャンセルと同じ
picker.addEventListener("click", function (event) {
  if (event.target === picker) {
    closePicker();
  }
});

// 入力フォームの共通の動き
//   onAdd     : 入力された文字（と、時刻・期限）を受け取って、データに足す処理
//   whenInput : 時刻・期限の欄（ないフォームでは省く）。未入力でも追加できる
function setupForm(formId, inputId, onAdd, whenInput) {
  const form = document.getElementById(formId);
  const input = document.getElementById(inputId);

  form.addEventListener("submit", function (event) {
    // フォームの標準動作（ページの再読み込み）を止める
    event.preventDefault();

    // 前後の空白は取り除く。何も入力されていなければ、何もしない
    const text = input.value.trim();
    if (text === "") {
      return;
    }

    onAdd(text, whenInput ? whenInput.value : "");
    saveData();
    renderAll();

    // 入力欄を空にして、続けて入力できるようにする
    input.value = "";
    if (whenInput) {
      clearWhenInputs();
    }
    input.focus();
  });
}

setupForm("schedule-form", "schedule-input", function (text, time) {
  const item = { id: createId(), text: text, done: false };
  if (time) {
    item.time = time;
  }
  getDay().schedule.push(item);
}, scheduleTimeInput);

setupForm("todo-form", "todo-input", function (text, due) {
  const item = { id: createId(), text: text, done: false };
  if (due) {
    item.due = due;
  }
  getDay().todo.push(item);
}, todoDueInput);

setupForm("achievement-form", "achievement-input", function (text) {
  getDay().achievements.push({ id: createId(), text: text });
});

// ===== 6. 日記 =====

const diaryInput = document.getElementById("diary-input");
const diarySaveButton = document.getElementById("diary-save");
const diaryEditButton = document.getElementById("diary-edit");
const diaryDeleteButton = document.getElementById("diary-delete");
const diaryMessage = document.getElementById("diary-message");
const diaryWarning = document.getElementById("diary-warning");

const diaryQa = document.getElementById("diary-qa");
const qaInputs = Array.from(document.querySelectorAll(".qa-input"));

// 日記の状態
//   編集中   : 入力できる。「保存」が押せる
//   編集中でない : 入力できない（読むだけ）。「編集」が押せる
function setDiaryEditing(editing) {
  [diaryInput].concat(qaInputs).forEach(function (input) {
    input.readOnly = !editing;
    input.tabIndex = editing ? 0 : -1; // 読むだけのときは、Tabキーでも入力欄に入れない
  });
  diarySaveButton.disabled = !editing;
  diaryEditButton.disabled = editing;
}

function qaValues() {
  return qaInputs.map(function (input) { return input.value; });
}

function hasText(answers) {
  return answers.some(function (answer) { return answer !== ""; });
}

// 消すものがないときは、「削除」を押せないようにする
function updateDiaryDelete() {
  const day = getDay();
  diaryDeleteButton.disabled = data.diaryType === "qa"
    ? !(day.answers || day.answersDraft)
    : !(day.diary || day.diaryDraft);
}

// --- 「削除」ボタン：確認してから、出している日の、出している形式の日記を完全に消す ---
const diaryDeleteDialog = document.getElementById("diary-delete-dialog");
let diaryDeleteTarget = null; // 確認を出したときの日付と形式（確認中に日付が変わっても、別の日を消さない）

diaryDeleteButton.addEventListener("click", function () {
  diaryDeleteTarget = { date: currentDate, type: data.diaryType };
  document.getElementById("diary-delete-text").textContent =
    formatDateKey(currentDate) + "の日記を削除します。削除すると元に戻せません。";
  diaryDeleteDialog.showModal();
});

document.getElementById("diary-delete-cancel").addEventListener("click", function () {
  diaryDeleteDialog.close(); // 何も消さない
});

document.getElementById("diary-delete-ok").addEventListener("click", function () {
  diaryDeleteDialog.close();
  eraseItem(["diary", diaryDeleteTarget.date, diaryDeleteTarget.type, Date.now()].join("|"));
  showDiary();
});

// 出している日の日記を、画面に表示する（選んだ形式のほうを出す。もう一方の内容は、そのまま残る）
function showDiary() {
  const day = getDay();
  const isQa = data.diaryType === "qa";
  diaryInput.hidden = isQa;
  diaryQa.hidden = !isQa;
  diaryMessage.textContent = "";

  let unsaved; // 「保存」を押していない書きかけがあるか
  let empty;   // まだ何も保存していないか

  if (isQa) {
    const saved = day.answers || ["", "", ""];
    unsaved = Boolean(day.answersDraft) && day.answersDraft.join("\u0000") !== saved.join("\u0000");
    const values = unsaved ? day.answersDraft : saved;
    qaInputs.forEach(function (input, i) { input.value = values[i] || ""; });
    empty = !day.answers;
  } else {
    unsaved = day.diaryDraft !== null && day.diaryDraft !== day.diary;
    diaryInput.value = unsaved ? day.diaryDraft : day.diary;
    empty = day.diary === "";
  }

  // 「保存」を押さずに閉じた → 一時保存した文章を戻して、編集中にする
  // 何も保存していないときは、すぐ書き始められるようにする
  diaryWarning.textContent = unsaved ? "まだ保存ボタンを押していません" : "";
  setDiaryEditing(unsaved || empty);
  updateDiaryDelete();
}

// --- 入力するたびに、一時保存する ---
diaryInput.addEventListener("input", function () {
  const day = getDay();
  day.diaryDraft = diaryInput.value;
  day.diaryAt = Date.now();
  saveData();
  updateDiaryDelete();
});

qaInputs.forEach(function (input) {
  input.addEventListener("input", function () {
    const day = getDay();
    const values = qaValues();
    if (hasText(values) || day.answers) {
      day.answersDraft = values;
    } else {
      delete day.answersDraft; // 全部消したら、書きかけはなし
    }
    day.answersAt = Date.now();
    saveData();
    updateDiaryDelete();
  });
});

// --- 「編集」ボタン：入力できるようにする ---
diaryEditButton.addEventListener("click", function () {
  setDiaryEditing(true);
  (data.diaryType === "qa" ? qaInputs[0] : diaryInput).focus();
});

// --- 「保存」ボタン ---
let diaryMessageTimer = null;

diarySaveButton.addEventListener("click", function () {
  const day = getDay();
  if (data.diaryType === "qa") {
    const values = qaValues();
    if (hasText(values)) {
      day.answers = values;
    } else {
      delete day.answers;
    }
    delete day.answersDraft; // 保存したので、一時保存は不要
  } else {
    day.diary = diaryInput.value;
    day.diaryDraft = null; // 保存したので、一時保存は不要
  }
  saveData();

  updateDiaryDelete();
  diaryWarning.textContent = "";  // 注意書きを消す
  setDiaryEditing(false);         // 入力できない状態に戻す

  // 「保存しました」を5秒だけ表示する
  diaryMessage.textContent = "保存しました";
  clearTimeout(diaryMessageTimer);
  diaryMessageTimer = setTimeout(function () {
    diaryMessage.textContent = "";
  }, 5000);
});

// ===== 7. 日付の切り替え =====

const currentDateEl = document.getElementById("current-date");

// 出している日付に合わせて、画面全体を切り替える
function showDate() {
  const isToday = currentDate === todayKey;

  currentDateEl.textContent = formatDateKey(currentDate) + (isToday ? "　今日" : "");

  // 入力途中の文字は、日付を変えたら消しておく
  ["schedule-input", "todo-input", "achievement-input"].forEach(function (id) {
    document.getElementById(id).value = "";
  });
  clearWhenInputs();

  clearTimeout(diaryMessageTimer);
  applyCards();    // 設定で選んだカードだけを出す
  renderAll();
  showDiary();
  renderCalendar(); // カレンダーのマークも、最新のデータに合わせる
  renderLists();    // 一覧のページも、最新のデータに合わせる
}

// ----- ホーム画面に表示するカード（設定画面で選ぶ） -----
const cardChoices = document.querySelectorAll("[data-card]"); // 設定画面のチェック欄

// 選んだカードだけを表示する。1枚もないときは、日付の行も隠して、案内だけを出す
//   ※ 隠すだけで、入力した内容は消さない
function applyCards() {
  let count = 0;
  CARD_IDS.forEach(function (id) {
    const shown = data.cards.indexOf(id) !== -1;
    document.getElementById(id).hidden = !shown;
    count += shown ? 1 : 0;
  });
  const home = document.getElementById("home-page");
  home.querySelector("nav").hidden = count === 0;
  document.getElementById("no-cards").hidden = count !== 0;
}

const settingsMessage = document.getElementById("settings-message");

// 設定画面のチェックを、保存されている内容に合わせる（保存しないで離れた変更は、取り消される）
function showCardChoices() {
  cardChoices.forEach(function (box) {
    box.checked = data.cards.indexOf(box.dataset.card) !== -1;
  });
  diaryTypeChoices.forEach(function (radio) {
    radio.checked = radio.value === data.diaryType;
  });
  updateDiaryTypeChoices();
  settingsMessage.textContent = "";
}

// 日記の形式（どちらか1つ）。「今日の日記」を表示しないときは、選べない
const diaryTypeChoices = document.querySelectorAll('input[name="diary-type"]');

function updateDiaryTypeChoices() {
  const usable = document.querySelector('[data-card="diary"]').checked;
  diaryTypeChoices.forEach(function (radio) {
    radio.disabled = !usable;
  });
}

diaryTypeChoices.forEach(function (radio) {
  radio.addEventListener("change", function () {
    settingsMessage.textContent = "";
  });
});

// チェックを変えただけでは、まだ反映しない（「保存」を押して反映する）
cardChoices.forEach(function (box) {
  box.addEventListener("change", function () {
    updateDiaryTypeChoices();
    settingsMessage.textContent = "";
  });
});

document.getElementById("settings-save").addEventListener("click", function () {
  data.cards = CARD_IDS.filter(function (id) {
    return document.querySelector('[data-card="' + id + '"]').checked;
  });
  data.diaryType = document.querySelector('input[name="diary-type"]:checked').value;
  saveData(); // アカウントに保存する（ほかの端末でも同じ表示になる）
  applyCards();
  showDiary(); // 選んだ形式のカードにする
  settingsMessage.textContent = "保存しました";
});

// 日付を切り替える
function changeDate(days) {
  currentDate = shiftDateKey(currentDate, days);
  saveData(); // 空のまま作られた日を片付ける
  showDate();
  recordHistory(); // 「戻る」で、前の日に戻れるようにする
}

document.getElementById("prev-day").addEventListener("click", function () {
  changeDate(-1);
});

document.getElementById("next-day").addEventListener("click", function () {
  changeDate(1);
});

// ===== 7.5 カレンダーのページ =====
//   ・日曜日始まり。上の「カレンダー」ボタンで、ホームと切り替える
//   ・今日の日付は、淡い緑で囲む

const PAGE_KEY = "hibi-note-page";
const calendarButton = document.getElementById("calendar-button");
const homeButton = document.getElementById("home-button");
const settingsButton = document.getElementById("settings-button");

// ページの一覧：名前 → 画面の部品（一度に見えるのは、このうち1つだけ）
const pages = {
  "home": document.getElementById("home-page"),
  "calendar": document.getElementById("calendar-page"),
  "settings": document.getElementById("settings-page"),
  "schedule-list": document.getElementById("schedule-list-page"),
  "todo-list": document.getElementById("todo-list-page"),
  "diary-list": document.getElementById("diary-list-page"),
  "achievement-list": document.getElementById("achievement-list-page")
};
let currentPage = "home";
const calendarTitle = document.getElementById("calendar-title");
const calendarBody = document.getElementById("calendar-body");

// 今、カレンダーに出している月（その月の1日）
let calendarMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1);

// その予定・ToDoは「まだ済んでいない」か（完了していない。削除したものは数えない）
//   同じものは、どの日でもまとめて完了／未完了になるので、1つの行を見れば分かる
function isStillUnfinished(item) {
  return !item.done && data.dropped.indexOf(originOf(item)) === -1;
}

// その日のマーク（日記・予定・ToDo）を作る。何も入力されていなければ null
function createMarks(day) {
  if (!day) {
    return null;
  }
  const box = document.createElement("div");
  box.className = "marks";

  function addMark(className, label) {
    const mark = document.createElement("span");
    mark.className = "mark " + className;
    mark.title = label;
    box.appendChild(mark);
    return mark;
  }

  // 日記：濃い緑
  if (day.diary !== "" || (day.diaryDraft !== null && day.diaryDraft !== "") || day.answers || day.answersDraft) {
    addMark("mark-diary", "日記");
  }

  // 予定：濃いベージュ
  if (day.schedule.length > 0) {
    const mark = addMark("mark-schedule", "予定");
    if (day.schedule.some(function (item) { return isStillUnfinished(item); })) {
      mark.classList.add("incomplete"); // 未完了あり → 濃い赤
      mark.title = "予定（未完了あり）";
    }
  }

  // ToDo：濃い紫
  if (day.todo.length > 0) {
    const mark = addMark("mark-todo", "ToDo");
    if (day.todo.some(function (item) { return isStillUnfinished(item); })) {
      mark.classList.add("incomplete"); // 未完了あり → 濃い赤
      mark.title = "ToDo（未完了あり）";
    }
  }

  return box.children.length > 0 ? box : null;
}

function renderCalendar() {

  const year = calendarMonth.getFullYear();
  const month = calendarMonth.getMonth();
  calendarTitle.textContent = year + "年" + (month + 1) + "月";
  calendarBody.replaceChildren();

  const firstWeekday = new Date(year, month, 1).getDay();       // 1日の曜日（日曜=0）
  const lastDate = new Date(year, month + 1, 0).getDate();      // その月の日数
  const weeks = Math.ceil((firstWeekday + lastDate) / 7);

  for (let w = 0; w < weeks; w++) {
    const tr = document.createElement("tr");
    for (let d = 0; d < 7; d++) {
      const td = document.createElement("td");
      const dayNumber = w * 7 + d - firstWeekday + 1;
      if (dayNumber >= 1 && dayNumber <= lastDate) {
        if (d === 0) { td.className = "sun"; }
        if (d === 6) { td.className = "sat"; }
        if (toDateKey(new Date(year, month, dayNumber)) === todayKey) {
          td.className += " today";
        }
        const span = document.createElement("span");
        span.className = "day-number";
        span.textContent = dayNumber;
        td.appendChild(span);

        // その日に、日記・予定・ToDo が入力されていれば、右下にマークを並べる
        const key0 = toDateKey(new Date(year, month, dayNumber));
        const marks = createMarks(data.days[key0]);
        if (marks) {
          td.appendChild(marks);
        }

        // 日付をタップしたら、その日のホームへ移動する
        td.classList.add("has-date");
        const key = toDateKey(new Date(year, month, dayNumber));
        td.addEventListener("click", function () {
          currentDate = key;
          showPage("home");
          showDate();
          window.scrollTo(0, 0);
        });
      }
      tr.appendChild(td);
    }
    calendarBody.appendChild(tr);
  }
}

// ページを切り替える（home / calendar / settings / schedule-list / todo-list / diary-list）
//   options.noHistory : 「戻る」「進む」の履歴には足さない（履歴から戻ってきたときに使う）
//   options.replace   : 履歴を足さず、今の履歴を書き換える（最初の表示のときに使う）
function showPage(name, options) {
  options = options || {};
  if (!pages[name]) {
    name = "home";
  }
  currentPage = name;
  Object.keys(pages).forEach(function (key) {
    pages[key].hidden = key !== name;
  });
  // 今いるページのボタンに印を付ける
  homeButton.classList.toggle("current", name === "home");
  calendarButton.classList.toggle("current", name === "calendar");
  settingsButton.classList.toggle("current", name === "settings");
  if (name === "settings") {
    showCardChoices();
  }
  // 今どのページを見ているか覚えておく（再読み込みしても、同じページに戻る）
  sessionStorage.setItem(PAGE_KEY, name);
  if (name === "calendar") {
    calendarMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
    renderCalendar();
  }
  renderLists();
  window.scrollTo(0, 0);
  if (!options.noHistory) {
    recordHistory(options.replace);
  }
}

// ===== 「戻る」「進む」ボタン（ブラウザ・スマホ）に対応する =====
//   ページ（ホーム・カレンダー・一覧）や、見ている日付を変えるたびに、履歴を1つ足す。
//   「戻る」「進む」が押されたら、その時のページと日付に戻す。

function recordHistory(replace) {
  const state = { page: currentPage, date: currentDate };
  const now = history.state;
  if (replace || !now) {
    history.replaceState(state, "");
  } else if (now.page !== state.page || now.date !== state.date) {
    history.pushState(state, "");
  }
}

window.addEventListener("popstate", function (event) {
  const state = event.state;
  picker.close(); // 時刻・期限を選ぶ画面が開いていたら閉じる
  diaryDeleteDialog.close(); // 日記の削除の確認も閉じる
  if (!withdrawing) {
    withdrawDialog.close(); // 退会の確認も閉じる
  }
  // ログインしていない画面では、何もしない
  if (!state || appScreen.hidden) {
    return;
  }
  currentDate = state.date || todayKey;
  showPage(state.page, { noHistory: true });
  showDate();
});

// 「ホーム」ボタン：今日の日付のホームに戻る
homeButton.addEventListener("click", function () {
  currentDate = todayKey;
  showPage("home");
  showDate();
});
calendarButton.addEventListener("click", function () {
  showPage("calendar");
});
settingsButton.addEventListener("click", function () {
  showPage("settings");
});
// ホームの「一覧」ボタン
document.querySelectorAll(".list-link").forEach(function (button) {
  button.addEventListener("click", function () {
    showPage(button.dataset.page);
  });
});

// ===== 一覧のページ（予定・ToDo・日記） =====
//   ・日付ごとに、古い日から順に並べる
//   ・日付の見出しをタップすると、その日のホームへ移動する
//   ・予定・ToDoは、入力した当日の分だけ出す（持ち越しでできたコピーは出さない）

// その日のホームへ移動する
function goToDay(key) {
  currentDate = key;
  showPage("home");
  showDate();
}

// 日付の見出しのボタンを作る
function createDayHeading(key) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "day-heading";
  button.textContent = formatDateKey(key);
  button.addEventListener("click", function () {
    goToDay(key);
  });
  return button;
}

// 予定・ToDoの一覧を描く
function renderChecklistPage(listName, bodyEl) {
  bodyEl.replaceChildren();
  let count = 0;

  Object.keys(data.days).sort().forEach(function (key) {
    const items = data.days[key][listName].filter(function (item) {
      return !item.carriedFrom; // 持ち越しのコピーは出さない
    });
    if (items.length === 0) {
      return;
    }
    count += items.length;

    const group = document.createElement("div");
    group.className = "list-group";
    group.appendChild(createDayHeading(key));

    const ul = document.createElement("ul");
    items.forEach(function (item) {
      const li = document.createElement("li");

      // チェックボックス：ここで付けると、ホームのカードにも反映される
      const checkbox = document.createElement("input");
      checkbox.type = "checkbox";
      checkbox.checked = item.done;
      checkbox.addEventListener("change", function () {
        setDoneForOrigin(originOf(item), checkbox.checked, todayKey);
        saveData();
        renderAll();   // ホームのカードを描き直す
        renderLists(); // 一覧も描き直す
      });

      const label = document.createElement("span");
      label.className = item.done ? "item-text done" : "item-text";
      label.textContent = item.text;

      li.appendChild(checkbox);
      li.appendChild(label);
      const when = createWhen(item);
      if (when) {
        li.appendChild(when);
      }

      // 持ち越されていて、まだ済んでいないものには、赤い「未完了」を付ける
      if (isStillUnfinished(item)) {
        const tag = document.createElement("span");
        tag.className = "pending";
        tag.textContent = "未完了";
        li.appendChild(tag);
      }
      ul.appendChild(li);
    });
    group.appendChild(ul);
    bodyEl.appendChild(group);
  });

  if (count === 0) {
    bodyEl.textContent = "まだありません。";
  }
}

// 日記の一覧を描く（自由に書いた日記も、質問の答えも、両方出す）
function renderDiaryPage(bodyEl) {
  bodyEl.replaceChildren();
  let count = 0;

  function addText(group, className, text) {
    const p = document.createElement("p");
    p.className = className;
    p.textContent = text;
    group.appendChild(p);
  }

  Object.keys(data.days).sort().forEach(function (key) {
    const day = data.days[key];
    const text = day.diary !== "" ? day.diary : (day.diaryDraft || "");
    const answers = day.answers || day.answersDraft;
    if (text === "" && !answers) {
      return;
    }
    count++;

    const group = document.createElement("div");
    group.className = "list-group";
    group.appendChild(createDayHeading(key));

    if (text !== "") {
      addText(group, "diary-text", text);
      if (day.diary === "") {
        addText(group, "warning", "まだ保存ボタンを押していません");
      }
    }
    if (answers) {
      answers.forEach(function (answer, i) {
        if (answer !== "") {
          addText(group, "diary-question", DIARY_QUESTIONS[i]);
          addText(group, "diary-text", answer);
        }
      });
      if (!day.answers) {
        addText(group, "warning", "まだ保存ボタンを押していません");
      }
    }
    bodyEl.appendChild(group);
  });

  if (count === 0) {
    bodyEl.textContent = "まだありません。";
  }
}

// 達成記録の一覧を描く
//   ・完了した ToDo／予定（完了にした日に載る）と、手動で書いた達成記録
//   ・古い日から順に並べる。日付の見出しをタップすると、その日のホームへ
function renderAchievementPage(bodyEl) {
  bodyEl.replaceChildren();
  let count = 0;

  Object.keys(data.days).sort().forEach(function (key) {
    const day = data.days[key];
    const texts = [];

    [["todo", "ToDo"], ["schedule", "予定"]].forEach(function (pair) {
      day[pair[0]].forEach(function (item) {
        if (isAchievement(item, key)) {
          texts.push(item.text + "（" + pair[1] + "から）");
        }
      });
    });
    day.achievements.forEach(function (item) {
      texts.push(item.text);
    });

    if (texts.length === 0) {
      return;
    }
    count += texts.length;

    const group = document.createElement("div");
    group.className = "list-group";
    group.appendChild(createDayHeading(key));

    const ul = document.createElement("ul");
    texts.forEach(function (text) {
      const li = document.createElement("li");
      li.textContent = text;
      ul.appendChild(li);
    });
    group.appendChild(ul);
    bodyEl.appendChild(group);
  });

  if (count === 0) {
    bodyEl.textContent = "まだありません。";
  }
}

// 今、見ている一覧のページだけ描き直す
function renderLists() {
  if (currentPage === "schedule-list") {
    renderChecklistPage("schedule", document.getElementById("schedule-list-body"));
  } else if (currentPage === "todo-list") {
    renderChecklistPage("todo", document.getElementById("todo-list-body"));
  } else if (currentPage === "achievement-list") {
    renderAchievementPage(document.getElementById("achievement-list-body"));
  } else if (currentPage === "diary-list") {
    renderDiaryPage(document.getElementById("diary-list-body"));
  }
}

document.getElementById("calendar-prev").addEventListener("click", function () {
  calendarMonth = new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() - 1, 1);
  renderCalendar();
});
document.getElementById("calendar-next").addEventListener("click", function () {
  calendarMonth = new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() + 1, 1);
  renderCalendar();
});
document.getElementById("calendar-today").addEventListener("click", function () {
  calendarMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
  renderCalendar();
});

// ===== 8. 日が変わったときの確認 =====

// ページを開いたままで日付が変わったら、持ち越しをして、画面を切り替える
function checkNewDay() {
  const nowKey = toDateKey(new Date());
  if (nowKey === todayKey) {
    return;
  }

  const wasViewingToday = currentDate === todayKey;
  todayKey = nowKey;
  carryOverUnfinished();
  if (wasViewingToday) {
    currentDate = todayKey; // 「今日」を見ていたなら、新しい今日へ
  }
  showDate();
  renderCalendar(); // カレンダーの「今日」の印も更新する
}

setInterval(checkNewDay, 60000);                // 1分ごとに確認
window.addEventListener("focus", checkNewDay);  // タブに戻ってきたときにも確認

// 次の午前0時ちょうどにも確認する（日付が変わった直後に、前日の未完了を出すため）
function scheduleMidnightCheck() {
  const now = new Date();
  const nextMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 1);
  setTimeout(function () {
    checkNewDay();
    scheduleMidnightCheck(); // 次の日の午前0時にも
  }, nextMidnight - now);
}
scheduleMidnightCheck();

// ===== 9. ログインと同期（Supabase） =====
//
// 考え方：
//   ・ユーザーごとのデータ全体（data）を、Supabase の user_data テーブルに1行で預ける
//   ・変更したら、少し待ってから（0.8秒）サーバーへ送る
//   ・ほかの端末で変更されていたら、30秒ごと／タブに戻ったときに取り込む
//   ・同時に2台で書き換えると、あとから送った方が勝つ（試作品の割り切り）

const config = window.HIBI_CONFIG || {};
const configured = Boolean(config.SUPABASE_URL && config.SUPABASE_ANON_KEY); // 設定が書かれているか
const backendEnabled = configured && Boolean(window.supabase);                // 設定済みで、読み込みもできたか
const LAST_USER_KEY = "hibi-note-user"; // この端末で最後にログインしたアカウントの目印

// ----- 「ログインしたままにする」 -----
//   チェックあり：ブラウザを閉じても、ログインしたまま
//   チェックなし：このサイトのタブをすべて閉じたら、次に開いたときはログインし直し
//   ※ ブラウザは、画面を閉じても裏で動き続けることがあるので、「タブが残っているか」で判断する
//     ・再読み込み → そのタブの目印（sessionStorage）が残っているので、ログインしたまま
//     ・別のタブ   → 開いているタブが「使用中の札」（Web Locks）を持っているので、ログインしたまま
const REMEMBER_KEY = "hibi-note-remember"; // "no" なら、タブをすべて閉じたらログアウト
const TAB_KEY = "hibi-note-tab";           // このタブでログインしていた目印
const OPEN_LOCK = "hibi-note-open";        // ログイン中のタブが持つ札
let holdingLock = false;

function markOpenTab() {
  sessionStorage.setItem(TAB_KEY, "1");
  if (!holdingLock && navigator.locks) {
    holdingLock = true;
    // 終わらない約束を渡して、タブが閉じられるまで札を持ち続ける
    navigator.locks.request(OPEN_LOCK, { mode: "shared" }, function () { return new Promise(function () {}); });
  }
}

async function otherTabIsOpen() {
  if (!navigator.locks) {
    return false;
  }
  const state = await navigator.locks.query();
  return state.held.some(function (lock) { return lock.name === OPEN_LOCK; });
}

// チェックなしでログインしたあと、タブがすべて閉じられていたら、この端末のログイン情報と控えを消す
//   （Supabase がログイン情報を読み込む前に実行する。ネットにつながらなくても消せる）
async function forgetClosedSession() {
  if (!configured || localStorage.getItem(REMEMBER_KEY) !== "no" || sessionStorage.getItem(TAB_KEY)) {
    return;
  }
  if (await otherTabIsOpen()) {
    return;
  }
  const projectId = new URL(config.SUPABASE_URL).hostname.split(".")[0];
  localStorage.removeItem("sb-" + projectId + "-auth-token");
  const lastUser = localStorage.getItem(LAST_USER_KEY);
  if (lastUser) {
    localStorage.removeItem(LEGACY_KEY + ":" + lastUser);
    localStorage.removeItem(LAST_USER_KEY);
  }
}

// flowType: "implicit" は、パスワード再設定のメールのリンクを開いたとき、
// 「再設定のリンクから来た」ことを、アドレスの中の type=recovery で判別できるようにする設定
// 作るのは boot() の中（上の後片付けが終わってから、ログイン情報を読み込ませるため）
let client = null;

const loginScreen = document.getElementById("login-screen");
const appScreen = document.getElementById("app-screen");
const authForm = document.getElementById("auth-form");
const authSubmit = document.getElementById("auth-submit");
const authToggle = document.getElementById("auth-toggle");
const forgotLink = document.getElementById("forgot-link");
const forgotWrap = document.getElementById("forgot-wrap");
const authIntro = document.getElementById("auth-intro");
const emailFields = document.getElementById("email-fields");
const passwordFields = document.getElementById("password-fields");
const passwordLabel = document.getElementById("password-label");
const authMessage = document.getElementById("auth-message");
const emailInput = document.getElementById("email");
const passwordInput = document.getElementById("password");
const rememberWrap = document.getElementById("remember-wrap");
const rememberInput = document.getElementById("remember-me");
const logoutButton = document.getElementById("logout-button");
const userEmailEl = document.getElementById("user-email");
const syncStatus = document.getElementById("sync-status");

let currentUser = null; // ログイン中のユーザー（いなければ null）
let remoteTimer = null; // サーバーへ送る予約
let remoteDirty = false; // まだサーバーへ送っていない変更があるか
let lastRemoteTime = 0; // サーバー側のデータの、最後の更新時刻（ミリ秒）
let remoteBusy = false; // サーバーとやりとり中か

function setSyncStatus(text) {
  syncStatus.textContent = text;
}

function showLogin() {
  picker.close();
  withdrawDialog.close();
  diaryDeleteDialog.close();
  appScreen.hidden = true;
  loginScreen.hidden = false;
}

function showApp() {
  showPage(sessionStorage.getItem(PAGE_KEY) || "home", { replace: true }); // 再読み込みしたときは、見ていたページのまま
  loginScreen.hidden = true;
  appScreen.hidden = false;
}

// --- サーバーへ送る ---

// 変更のあと、少し待ってから送る（入力のたびに送らないため）
function scheduleRemoteSave() {
  if (!backendEnabled || !currentUser) {
    return;
  }
  remoteDirty = true;
  setSyncStatus("同期中…");
  clearTimeout(remoteTimer);
  remoteTimer = setTimeout(pushRemote, 800);
}

// 今のデータをサーバーへ送る（送れたら true）
async function pushRemote() {
  if (!backendEnabled || !currentUser || !remoteDirty || remoteBusy) {
    return !remoteDirty;
  }
  clearTimeout(remoteTimer);
  remoteBusy = true;
  remoteDirty = false; // 送っている間にまた変更があれば、true に戻る

  const userId = currentUser.id;
  let sentAt;
  let result;
  try {
    // ほかの端末で消されたものが、この端末の古いデータから復活しないように、先に確かめる
    const latest = await client.from("user_data").select("data, updated_at").eq("user_id", userId).maybeSingle();
    if (latest.error) {
      throw latest.error;
    }
    if (!currentUser || currentUser.id !== userId) {
      remoteBusy = false;
      return false;
    }
    if (latest.data && new Date(latest.data.updated_at).getTime() > lastRemoteTime) {
      const other = parseData(latest.data.data);
      if (purgeErased(other.erased.concat(other.dropped))) {
        localStorage.setItem(storageKey, JSON.stringify(data));
        renderAll();
        showDiary();
        renderCalendar();
        renderLists();
      }
    }
    sentAt = new Date();
    result = await client.from("user_data").upsert({
      user_id: currentUser.id,
      data: JSON.parse(JSON.stringify(data)), // この瞬間のデータのコピーを送る
      updated_at: sentAt.toISOString()
    });
  } catch (error) {
    result = { error: error };
  }
  remoteBusy = false;

  if (result.error) {
    // ほかの端末で退会していた場合は、ログイン画面に戻す
    if (currentUser && await leaveIfDeleted(currentUser.id)) {
      return false;
    }
    remoteDirty = true;
    setSyncStatus("同期できませんでした（あとでもう一度送ります）");
    return false;
  }

  lastRemoteTime = sentAt.getTime();
  if (remoteDirty) {
    scheduleRemoteSave(); // 送っている間に、また変更があった
  } else {
    localStorage.removeItem(pendingEraseKey()); // 削除がサーバーに届いた
    setSyncStatus("同期済み");
  }
  return true;
}

// --- サーバーから取り込む ---

// ほかの端末で変更されていたら、取り込む
async function pullRemote() {
  if (!backendEnabled || !currentUser || remoteBusy) {
    return;
  }
  if (remoteDirty) {
    await pushRemote(); // 自分の変更が先
    return;
  }

  remoteBusy = true;
  let result;
  try {
    result = await client.from("user_data").select("data, updated_at").eq("user_id", currentUser.id).maybeSingle();
  } catch (error) {
    result = { error: error };
  }
  remoteBusy = false;

  if (result.error || !result.data || remoteDirty || !currentUser) {
    return;
  }

  const remoteTime = new Date(result.data.updated_at).getTime();
  if (remoteTime > lastRemoteTime) {
    setData(parseData(result.data.data));
    lastRemoteTime = remoteTime;
    localStorage.setItem(storageKey, JSON.stringify(data));
    if (purgeErased([])) {
      saveData(); // 削除の残りがあれば消して、サーバーにも送る
    }
    carryOverUnfinished();
    showDate();
    setSyncStatus("同期済み");
  }
}

// --- ログイン・ログアウト ---

// ログインできたときの処理：データを読み込んで、ホーム画面を出す
async function onSignedIn(user) {
  currentUser = user;
  markOpenTab(); // このタブが開いている目印
  localStorage.setItem(LAST_USER_KEY, user.id); // あとで、退会済みかを確かめられるように覚えておく
  storageKey = LEGACY_KEY + ":" + user.id;
  userEmailEl.textContent = user.email || "";
  setSyncStatus("読み込み中…");

  let result;
  try {
    result = await client.from("user_data").select("data, updated_at").eq("user_id", user.id).maybeSingle();
  } catch (error) {
    result = { error: error };
  }

  const cached = localStorage.getItem(storageKey);

  if (result.error) {
    // サーバーに届かない → このブラウザに残っているデータで始める
    setData(parseData(cached));
    setSyncStatus("サーバーに接続できません（このブラウザのデータを表示中）");
  } else if (result.data) {
    // サーバーにデータがある → それを使う
    setData(parseData(result.data.data));
    lastRemoteTime = new Date(result.data.updated_at).getTime();
    localStorage.setItem(storageKey, JSON.stringify(data));
    setSyncStatus("同期済み");
  } else {
    // 初めてのログイン → ログインなしで使っていたデータがあれば、引き継ぐ
    const legacy = localStorage.getItem(LEGACY_KEY);
    setData(parseData(cached || legacy));
    if (!cached && legacy) {
      localStorage.removeItem(LEGACY_KEY); // 引き継いだので、片付ける（別のアカウントに入らないように）
    }
    saveData(); // サーバーに、最初のデータを送る
  }

  // 前に送れなかった削除があれば、ここで消して、送り直す
  const pending = pendingErases();
  if (purgeErased(pending) || pending.length > 0) {
    saveData();
  }

  showApp();
  carryOverUnfinished();
  showDate();
}

// ログアウトした状態の画面に戻す（何度呼んでもよい）
function resetToLogin() {
  if (!currentUser) {
    return;
  }
  sessionStorage.removeItem(PAGE_KEY); // 次にログインしたときは、ホームから
  clearTimeout(remoteTimer);
  currentUser = null;
  remoteDirty = false;
  lastRemoteTime = 0;
  storageKey = LEGACY_KEY;
  setData({ days: {}, dropped: [] }); // 前の人のデータを画面に残さない
  userEmailEl.textContent = "";
  setSyncStatus("");
  clearAuthInputs(); // ログアウトのあとも、空欄で出す
  setAuthMode("login");
  showLogin();
}

// ----- ほかの端末で退会していたとき -----

// そのアカウントが退会済みなら、この端末の控えを消して、ログイン画面に戻す（戻したら true）
//   サーバーが「ない」とはっきり答えたときだけ。つながらないときは、何もしない
async function leaveIfDeleted(userId) {
  let result;
  try {
    result = await client.rpc("account_exists", { account_id: userId });
  } catch (error) {
    return false;
  }
  if (result.error || result.data !== false) {
    return false;
  }

  localStorage.removeItem(LEGACY_KEY + ":" + userId);
  localStorage.removeItem("hibi-note-erase:" + userId);
  localStorage.removeItem(LAST_USER_KEY);
  remoteDirty = false;
  try {
    await client.auth.signOut({ scope: "local" });
  } catch (error) {
    // アカウントはもうないので、画面はログイン前に戻す
  }
  resetToLogin();
  showLogin();
  setAuthMode("login");
  showRedMessage("このアカウントは退会済みです");
  return true;
}

// ログイン画面に、赤文字のお知らせを出す
function showRedMessage(text) {
  authMessage.textContent = text;
  authMessage.classList.add("withdrawn");
}

// ===== パスワードの決まり =====
//   ・6文字以上、72文字以内
//   ・使える文字：半角の英数字と、記号は「-」（ハイフン）「_」（アンダーバー）「¥」だけ
//     （「¥」は、キーボードによって「\」の形の文字として入力されることもあるため、どちらも使える）
// ※ 決まりを確かめるのは、新規登録とパスワードの再設定のとき。
//   ログインのときは確かめない（決まりを作る前に登録した人も、入れるように）
function checkPassword(password) {
  if (password.length < 6) {
    return "パスワードは6文字以上にしてください。";
  }
  if (password.length > 72) {
    return "パスワードは72文字以内にしてください。";
  }
  if (!/^[A-Za-z0-9_\-\\\u00A5]+$/.test(password)) {
    return "パスワードに使えない文字が入っています。使えるのは、半角の英数字と、記号は「-」「_」「¥」だけです。";
  }
  return "";
}

// ===== ログイン画面の切り替え =====
//   login    : ログイン
//   signup   : 新規登録
//   reset    : パスワードを忘れたとき（再設定のメールを送る）
//   recovery : 再設定のメールのリンクから来たとき（新しいパスワードを決める）
let authMode = "login";

function setAuthMode(mode) {
  authMode = mode;
  authMessage.textContent = "";
  authMessage.classList.remove("withdrawn");

  const needsEmail = mode !== "recovery";
  const needsPassword = mode !== "reset";

  emailFields.hidden = !needsEmail;
  emailInput.required = needsEmail;
  passwordFields.hidden = !needsPassword;
  passwordInput.required = needsPassword;
  passwordInput.autocomplete = (mode === "signup" || mode === "recovery") ? "new-password" : "current-password";
  passwordLabel.textContent = mode === "recovery" ? "新しいパスワード（6文字以上）" : "パスワード（6文字以上）";

  authSubmit.textContent = {
    login: "ログイン",
    signup: "新規登録",
    reset: "再設定のメールを送る",
    recovery: "パスワードを変更する"
  }[mode];

  authIntro.textContent = {
    login: "毎日を、やさしく記録しよう。",
    signup: "メールアドレスとパスワードで、登録します。",
    reset: "登録したメールアドレスに、パスワードを再設定するためのメールを送ります。",
    recovery: "新しいパスワードを決めてください。"
  }[mode];

  rememberWrap.hidden = mode !== "login" && mode !== "signup";
  forgotWrap.hidden = mode !== "login";
  authToggle.hidden = mode === "recovery";
  authToggle.textContent = mode === "login" ? "はじめての方は新規登録" : "ログインに戻る";
}

// 再設定のメールのリンクから来たとき：新しいパスワードを決める画面を出す
function enterRecovery() {
  if (currentUser) {
    resetToLogin(); // ログイン中の画面があれば、片付ける（セッションは残す）
  }
  appScreen.hidden = true;
  loginScreen.hidden = false;
  setAuthMode("recovery");
}

// エラーを、やさしい日本語にする
function authErrorMessage(error) {
  const text = String((error && error.message) || error || "");
  if (/invalid login credentials/i.test(text)) {
    return "メールアドレスかパスワードが違います。";
  }
  if (/already registered|already been registered/i.test(text)) {
    return "このメールアドレスは、すでに登録されています。ログインしてください。";
  }
  if (/email not confirmed/i.test(text)) {
    return "メールの確認がまだです。届いたメールのリンクを開いてください。";
  }
  if (/password should be at least|at least 6/i.test(text)) {
    return "パスワードは6文字以上にしてください。";
  }
  if (/valid email|invalid email|email address .* invalid/i.test(text)) {
    return "メールアドレスの形が正しくありません。";
  }
  if (/only request this after/i.test(text)) {
    return "続けて送ることはできません。1分ほど待ってから、もう一度どうぞ。";
  }
  if (/rate limit|too many/i.test(text)) {
    return "短い時間に何度も試されました。しばらく待ってからもう一度どうぞ。";
  }
  if (/different from the old|same as the old/i.test(text)) {
    return "いまのパスワードと同じです。違うパスワードにしてください。";
  }
  if (/session missing|session expired|token.*(expired|invalid)|expired|otp/i.test(text)) {
    return "リンクの期限が切れているか、無効です。もう一度、再設定のメールを送ってください。";
  }
  if (/weak|pwned|easy to guess/i.test(text)) {
    return "このパスワードは推測されやすいため、使えません。別のものにしてください。";
  }
  if (/failed to fetch|network/i.test(text)) {
    return "サーバーに接続できません。ネットワークを確認してください。";
  }
  return "うまくいきませんでした：" + text;
}

// ----- ログイン画面は、空欄で出す -----
//   ブラウザに保存されたメールアドレスとパスワードが、開いただけで入らないように、
//   欄は「読み取り専用」にしておき、触ったときに入力できるようにする
//   （ブラウザは、読み取り専用の欄には自動入力しない）
function unlockAuthInputs() {
  emailInput.readOnly = false;
  passwordInput.readOnly = false;
}

function clearAuthInputs() {
  emailInput.value = "";
  passwordInput.value = "";
  rememberInput.checked = false;
  emailInput.readOnly = true;
  passwordInput.readOnly = true;
}

[emailInput, passwordInput].forEach(function (input) {
  input.addEventListener("pointerdown", unlockAuthInputs); // スマホでキーボードが出るように、フォーカスより先に外す
  input.addEventListener("focus", unlockAuthInputs);       // Tabキーで移ってきたとき
});
// 何も触らずにボタンを押したときも、「入力してください」の確認が働くようにする
authSubmit.addEventListener("click", unlockAuthInputs);

// 「パスワードを表示する」：入力した文字を目で確かめられるようにする（スマホでの打ち間違い対策）
document.getElementById("show-password").addEventListener("change", function (event) {
  passwordInput.type = event.target.checked ? "text" : "password";
});

// 「はじめての方は新規登録」／「ログインに戻る」
authToggle.addEventListener("click", function (event) {
  event.preventDefault();
  setAuthMode(authMode === "login" ? "signup" : "login");
});

// 「パスワードをお忘れの方はこちら」
forgotLink.addEventListener("click", function (event) {
  event.preventDefault();
  setAuthMode("reset");
});

// 再設定のメールのリンクを開いたときに戻ってくる場所（このページ）
function passwordResetRedirectUrl() {
  return location.origin + location.pathname.replace(/index\.html$/, "");
}

authForm.addEventListener("submit", async function (event) {
  event.preventDefault();
  if (!backendEnabled) {
    return;
  }

  const email = emailInput.value.trim();
  const password = passwordInput.value;

  // 新規登録・パスワードの変更のときは、パスワードの決まりを先に確かめる
  if (authMode === "signup" || authMode === "recovery") {
    const problem = checkPassword(password);
    if (problem) {
      authMessage.textContent = problem;
      return;
    }
  }

  authSubmit.disabled = true;
  authMessage.classList.remove("withdrawn");
  authMessage.textContent = "処理中…";

  // 「ログインしたままにする」の選択を覚える（ログイン・新規登録のとき）
  if (authMode === "login" || authMode === "signup") {
    localStorage.setItem(REMEMBER_KEY, rememberInput.checked ? "yes" : "no");
    sessionStorage.setItem(TAB_KEY, "1"); // メールのリンクなどで読み込み直しても、消されないように
  }

  try {
    if (authMode === "signup") {
      const result = await client.auth.signUp({ email: email, password: password });
      if (result.error) {
        authMessage.textContent = authErrorMessage(result.error);
      } else if (result.data && result.data.session) {
        authMessage.textContent = "";
        await onSignedIn(result.data.user);
      } else {
        // メールの確認が必要な設定のとき
        setAuthMode("login");
        authMessage.textContent = "確認のメールを送りました。メールのリンクを開いてから、ログインしてください。";
      }
    } else if (authMode === "reset") {
      // 再設定のメールを送る（登録がないメールアドレスでも、同じ表示にする）
      const result = await client.auth.resetPasswordForEmail(email, { redirectTo: passwordResetRedirectUrl() });
      if (result.error) {
        authMessage.textContent = authErrorMessage(result.error);
      } else {
        setAuthMode("login");
        authMessage.textContent = "登録されているメールアドレスなら、再設定のメールを送りました。メールのリンクを開いてください。届かないときは、迷惑メールのフォルダも確認してください。";
      }
    } else if (authMode === "recovery") {
      // 新しいパスワードに変える
      const result = await client.auth.updateUser({ password: password });
      if (result.error) {
        authMessage.textContent = authErrorMessage(result.error);
      } else {
        authMessage.textContent = "";
        history.replaceState(null, "", location.pathname + location.search); // アドレスの中の再設定用の文字を消す
        await onSignedIn(result.data.user);
      }
    } else {
      const result = await client.auth.signInWithPassword({ email: email, password: password });
      if (result.error) {
        authMessage.textContent = authErrorMessage(result.error);
      } else {
        authMessage.textContent = "";
        await onSignedIn(result.data.user);
      }
    }
  } catch (error) {
    authMessage.textContent = authErrorMessage(error);
  }

  authSubmit.disabled = false;
});

logoutButton.addEventListener("click", async function () {
  logoutButton.disabled = true;
  const cacheKey = storageKey;

  // 送っていない変更があれば、先にサーバーへ送る
  const sent = await pushRemote();
  localStorage.removeItem(LAST_USER_KEY); // 自分でログアウトしたときは、確かめない

  try {
    await client.auth.signOut();
  } catch (error) {
    // サインアウトに失敗しても、画面はログイン前に戻す
  }

  // サーバーに預けられたなら、このブラウザの控えは消す（共用のパソコン対策）
  if (sent) {
    localStorage.removeItem(cacheKey);
  }
  resetToLogin();
  logoutButton.disabled = false;
});

// ----- 退会 -----
//   確認の画面で「退会する」を押すと、アカウントとデータをすべて削除して、ログイン画面に戻る
const withdrawButton = document.getElementById("withdraw-button");
const withdrawDialog = document.getElementById("withdraw-dialog");
const withdrawError = document.getElementById("withdraw-error");
const withdrawOk = document.getElementById("withdraw-ok");
const withdrawCancel = document.getElementById("withdraw-cancel");
let withdrawing = false; // 削除している途中か

function setWithdrawing(busy) {
  withdrawing = busy;
  withdrawOk.disabled = busy;
  withdrawCancel.disabled = busy;
}

withdrawButton.addEventListener("click", function () {
  withdrawError.textContent = "";
  withdrawDialog.showModal();
});

withdrawCancel.addEventListener("click", function () {
  withdrawDialog.close(); // 何も変えずに、元の画面へ
});

// 削除している途中は、Escキーで閉じられないようにする
withdrawDialog.addEventListener("cancel", function (event) {
  if (withdrawing) {
    event.preventDefault();
  }
});

withdrawOk.addEventListener("click", async function () {
  if (!backendEnabled || !currentUser || withdrawing) {
    return;
  }
  setWithdrawing(true);
  withdrawError.textContent = "削除しています…";
  const cacheKey = storageKey;
  clearTimeout(remoteTimer); // 削除の途中で、データを送らないようにする

  let result;
  try {
    result = await client.rpc("delete_own_account");
  } catch (error) {
    result = { error: error };
  }

  // 削除できなかったときは、何も消さずに、そのことを知らせる
  if (result.error) {
    setWithdrawing(false);
    withdrawError.textContent = "退会できませんでした。データは削除されていません。時間をおいて、もう一度お試しください。";
    if (remoteDirty) {
      scheduleRemoteSave();
    }
    return;
  }

  localStorage.removeItem(cacheKey); // このブラウザの控えも消す
  localStorage.removeItem(pendingEraseKey());
  localStorage.removeItem(LAST_USER_KEY); // この端末には「退会してすべてのデータを削除しました」を出す
  remoteDirty = false;
  try {
    await client.auth.signOut({ scope: "local" }); // このブラウザのログイン情報を消す
  } catch (error) {
    // アカウントは削除済みなので、画面はログイン前に戻す
  }
  resetToLogin();
  setWithdrawing(false);
  showRedMessage("退会してすべてのデータを削除しました");
});

// ===== 10. 最初の表示 =====

async function boot() {
  if (!configured) {
    // 設定がまだ → ログインなしで、このブラウザの中だけに保存して使う
    setData(parseData(localStorage.getItem(LEGACY_KEY)));
    logoutButton.hidden = true;
    withdrawButton.hidden = true;
    setSyncStatus("ログインなし（このブラウザだけに保存）");
    showApp();
    carryOverUnfinished();
    showDate();
    return;
  }

  if (!backendEnabled) {
    // 設定はあるのに、Supabase を読み込めなかった
    showLogin();
    authSubmit.disabled = true;
    authMessage.textContent = "Supabase を読み込めませんでした。ネットワークを確認して、ページを開き直してください。";
    return;
  }

  await forgetClosedSession(); // チェックなしで閉じていたら、先にログイン情報を消す
  client = window.supabase.createClient(config.SUPABASE_URL, config.SUPABASE_ANON_KEY, { auth: { flowType: "implicit" } });

  // 再設定のメールのリンクから来たか（アドレスの中に type=recovery がある）
  const fromResetLink = /type=recovery/.test(location.hash);

  client.auth.onAuthStateChange(function (event) {
    if (event === "SIGNED_OUT") {
      // ほかのタブでのログアウトや、ログインが切れたとき
      resetToLogin();
      const lastUser = localStorage.getItem(LAST_USER_KEY);
      if (lastUser) {
        // この中から直接 Supabase を呼ぶと固まることがあるため、少しあとで確かめる
        setTimeout(function () { leaveIfDeleted(lastUser); }, 0);
      }
    } else if (event === "PASSWORD_RECOVERY") {
      // 再設定のメールのリンクから来たとき
      enterRecovery();
    }
  });

  // すでにログインしているか
  let session = null;
  try {
    const result = await client.auth.getSession();
    session = result.data && result.data.session;
  } catch (error) {
    session = null;
  }

  if (fromResetLink) {
    // 再設定のリンクから来たときは、ホーム画面ではなく、新しいパスワードの画面を出す
    enterRecovery();
  } else if (session) {
    await onSignedIn(session.user);
  } else {
    showLogin();
    // ログインが切れた理由が、ほかの端末での退会かもしれない
    const lastUser = localStorage.getItem(LAST_USER_KEY);
    if (lastUser) {
      await leaveIfDeleted(lastUser);
    }
  }

  // ほかの端末の変更を取り込む（30秒ごと／タブに戻ったとき）
  setInterval(pullRemote, 30000);
  window.addEventListener("focus", pullRemote);
  document.addEventListener("visibilitychange", function () {
    if (!document.hidden) {
      pullRemote();
    }
  });
}

boot();
