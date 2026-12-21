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

let todayKey = toDateKey(new Date()); // 今日
let currentDate = todayKey;            // 今、画面に出している日付

// ===== 2. データの保存と読み込み =====

const STORAGE_KEY = "hibi-note-data"; // ブラウザに保存するときの名前

// 1日ぶんの、空のデータ
//   schedule     : 予定   [{ id, text, done, originId, carriedFrom }]
//   todo         : ToDo   [{ id, text, done, originId, carriedFrom }]
//                  （originId と carriedFrom は、前の日の未完了から作ったコピーにだけ入る。
//                    originId＝元の行の目印、carriedFrom＝最初に入力した日）
//   achievements : 手動で書いた達成記録 [{ id, text }]
//   diary        : 日記の本文（「保存」を押した文字）
//   diaryDraft   : 日記の一時保存（書いている途中の文字。なければ null）
function emptyDay() {
  return { schedule: [], todo: [], achievements: [], diary: "", diaryDraft: null };
}

// 1日ぶんのデータが空かどうか
function isEmptyDay(day) {
  return day.schedule.length === 0 && day.todo.length === 0 && day.achievements.length === 0 &&
    day.diary === "" && day.diaryDraft === null;
}

// 保存されたデータを読み込む（なければ、空のデータから始める）
function loadData() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));

    // 新しい形：日付ごとに分けて保存されている
    if (saved && saved.days && typeof saved.days === "object") {
      // 削除したものの記録がない古いデータには、空の記録を入れておく
      if (!Array.isArray(saved.dropped)) {
        saved.dropped = [];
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
      return { days: days, dropped: [] };
    }
  } catch (error) {
    // 保存データが壊れていた場合は、空から始める
  }
  return { days: {}, dropped: [] };
}

// 今のデータをブラウザに保存する（空の日は保存しない）
function saveData() {
  Object.keys(data.days).forEach(function (key) {
    if (isEmptyDay(data.days[key])) {
      delete data.days[key];
    }
  });
  localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
}

// 行ごとの目印（id）を作る
function createId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

// データ本体： { days: { "2026-12-21": 1日ぶんのデータ, ... }, dropped: [削除された予定・ToDoの目印, ...] }
const data = loadData();

// 予定・ToDo の「同じもの」を見分ける目印
//   最初に入力した行の id が目印。翌日以降のコピーにも同じ目印（originId）を持たせる
function originOf(item) {
  return item.originId || item.id;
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

  let changed = false;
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

          carried.push({
            id: createId(),
            originId: originOf(item),
            text: item.text,
            done: false,
            carriedFrom: item.carriedFrom || key // 最初に入力した日
          });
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
      item.done = checkbox.checked;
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
      // 削除したものは、翌日以降にも出さない
      data.dropped.push(originOf(item));

      const day = getDay();
      day[key] = day[key].filter(function (other) {
        return other.id !== item.id;
      });
      saveData();
      renderAll();
    });

    li.appendChild(checkbox);
    li.appendChild(label);

    // 持ち越してきたものには、元の日付を小さく表示する
    if (item.carriedFrom) {
      const carried = document.createElement("span");
      carried.className = "carried";
      carried.textContent = "（" + formatShortDateKey(item.carriedFrom) + "未完了）";
      li.appendChild(carried);
    }

    li.appendChild(deleteButton);

    // 完了していれば「完了済」、していなければ「未完了」の一覧へ
    (item.done ? doneListEl : listEl).appendChild(li);
  });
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
      if (!item.done) {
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
        item.done = false;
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
      const current = getDay();
      current.achievements = current.achievements.filter(function (other) {
        return other.id !== item.id;
      });
      saveData();
      renderAll();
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

// 入力フォームの共通の動き
//   onAdd : 入力された文字を受け取って、データに足す処理
function setupForm(formId, inputId, onAdd) {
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

    onAdd(text);
    saveData();
    renderAll();

    // 入力欄を空にして、続けて入力できるようにする
    input.value = "";
    input.focus();
  });
}

setupForm("schedule-form", "schedule-input", function (text) {
  getDay().schedule.push({ id: createId(), text: text, done: false });
});

setupForm("todo-form", "todo-input", function (text) {
  getDay().todo.push({ id: createId(), text: text, done: false });
});

setupForm("achievement-form", "achievement-input", function (text) {
  getDay().achievements.push({ id: createId(), text: text });
});

// ===== 6. 日記 =====

const diaryInput = document.getElementById("diary-input");
const diarySaveButton = document.getElementById("diary-save");
const diaryEditButton = document.getElementById("diary-edit");
const diaryMessage = document.getElementById("diary-message");
const diaryWarning = document.getElementById("diary-warning");

// 日記の状態
//   編集中   : 入力できる。「保存」が押せる
//   編集中でない : 入力できない（読むだけ）。「編集」が押せる
function setDiaryEditing(editing) {
  diaryInput.readOnly = !editing;
  diaryInput.tabIndex = editing ? 0 : -1; // 読むだけのときは、Tabキーでも入力欄に入れない
  diarySaveButton.disabled = !editing;
  diaryEditButton.disabled = editing;
}

// 出している日の日記を、画面に表示する
function showDiary() {
  const day = getDay();

  diaryMessage.textContent = "";

  if (day.diaryDraft !== null && day.diaryDraft !== day.diary) {
    // 「保存」を押さずに閉じた → 一時保存した文章を戻して、編集中にする
    diaryInput.value = day.diaryDraft;
    diaryWarning.textContent = "まだ保存ボタンを押していません";
    setDiaryEditing(true);
  } else {
    // 保存済みの日記を表示する
    diaryInput.value = day.diary;
    diaryWarning.textContent = "";
    // 何も保存していないときは、すぐ書き始められるようにする
    setDiaryEditing(day.diary === "");
  }
}

// --- 入力するたびに、一時保存する ---
diaryInput.addEventListener("input", function () {
  getDay().diaryDraft = diaryInput.value;
  saveData();
});

// --- 「編集」ボタン：入力できるようにする ---
diaryEditButton.addEventListener("click", function () {
  setDiaryEditing(true);
  diaryInput.focus();
});

// --- 「保存」ボタン ---
let diaryMessageTimer = null;

diarySaveButton.addEventListener("click", function () {
  const day = getDay();
  day.diary = diaryInput.value;
  day.diaryDraft = null; // 保存したので、一時保存は不要
  saveData();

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
const scheduleTitle = document.getElementById("schedule-title");
const diaryTitle = document.getElementById("diary-title");

// 出している日付に合わせて、画面全体を切り替える
function showDate() {
  const isToday = currentDate === todayKey;

  currentDateEl.textContent = formatDateKey(currentDate) + (isToday ? "　今日" : "");
  scheduleTitle.textContent = isToday ? "今日の予定" : "予定";
  diaryTitle.textContent = isToday ? "今日の日記" : "日記";

  // 入力途中の文字は、日付を変えたら消しておく
  ["schedule-input", "todo-input", "achievement-input"].forEach(function (id) {
    document.getElementById(id).value = "";
  });

  clearTimeout(diaryMessageTimer);
  renderAll();
  showDiary();
}

// 日付を切り替える
function changeDate(days) {
  currentDate = shiftDateKey(currentDate, days);
  saveData(); // 空のまま作られた日を片付ける
  showDate();
}

document.getElementById("prev-day").addEventListener("click", function () {
  changeDate(-1);
});

document.getElementById("next-day").addEventListener("click", function () {
  changeDate(1);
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

// ===== 9. 最初の表示 =====
// ページを開いたとき、持ち越しをして、今日の日付で画面を描く
carryOverUnfinished();
showDate();
