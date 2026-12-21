// =====================================================
// Hibi Note の動き
//
// 考え方：
//   ① データ（予定・ToDo・達成記録）を、ひとつの入れ物 "data" に持つ
//   ② データが変わったら、ブラウザに保存する（localStorage）
//   ③ 保存したあと、画面を "data" の中身で描き直す（renderAll）
// 画面を直接いじるのではなく、データを変えて描き直す方式です。
// =====================================================

// ===== 1. データの保存と読み込み =====

const STORAGE_KEY = "hibi-note-data"; // ブラウザに保存するときの名前

// 保存されたデータを読み込む（なければ、空のデータから始める）
function loadData() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (saved && Array.isArray(saved.schedule) && Array.isArray(saved.todo) && Array.isArray(saved.achievements)) {
      // 日記を足す前に保存したデータには diary がないので、空の文字を入れておく
      if (typeof saved.diary !== "string") {
        saved.diary = "";
      }
      // 一時保存（下書き）がないデータには、空（null）を入れておく
      if (typeof saved.diaryDraft !== "string") {
        saved.diaryDraft = null;
      }
      return saved;
    }
  } catch (error) {
    // 保存データが壊れていた場合は、空から始める
  }
  return { schedule: [], todo: [], achievements: [], diary: "", diaryDraft: null };
}

// 今のデータをブラウザに保存する
function saveData() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
}

// 行ごとの目印（id）を作る
function createId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

// データ本体
//   schedule     : 予定   [{ id, text, done }]
//   todo         : ToDo   [{ id, text, done }]
//   achievements : 手動で書いた達成記録 [{ id, text }]
//   diary        : 日記の本文（「保存」を押した文字）
//   diaryDraft   : 日記の一時保存（書いている途中の文字。なければ null）
const data = loadData();

// ===== 2. HTMLの部品 =====

const scheduleList = document.getElementById("schedule-list");
const scheduleDoneList = document.getElementById("schedule-done-list");
const todoList = document.getElementById("todo-list");
const todoDoneList = document.getElementById("todo-done-list");
const achievementList = document.getElementById("achievement-list");

// ===== 3. 画面を描く =====

// 予定／ToDo の一覧を描く
//   key : "schedule" か "todo"
function renderChecklist(key, listEl, doneListEl) {
  listEl.replaceChildren();
  doneListEl.replaceChildren();

  data[key].forEach(function (item) {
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
      data[key] = data[key].filter(function (other) {
        return other.id !== item.id;
      });
      saveData();
      renderAll();
    });

    li.appendChild(checkbox);
    li.appendChild(label);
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

  // 完了した ToDo／予定
  [["todo", "ToDo"], ["schedule", "予定"]].forEach(function (pair) {
    const key = pair[0];
    const sourceName = pair[1];

    data[key].forEach(function (item) {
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
  data.achievements.forEach(function (item) {
    const li = document.createElement("li");

    const label = document.createElement("span");
    label.textContent = item.text;

    const deleteButton = document.createElement("button");
    deleteButton.type = "button";
    deleteButton.textContent = "削除";
    deleteButton.addEventListener("click", function () {
      data.achievements = data.achievements.filter(function (other) {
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
  renderChecklist("schedule", scheduleList, scheduleDoneList);
  renderChecklist("todo", todoList, todoDoneList);
  renderAchievements();
}

// ===== 4. 追加フォーム =====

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
  data.schedule.push({ id: createId(), text: text, done: false });
});

setupForm("todo-form", "todo-input", function (text) {
  data.todo.push({ id: createId(), text: text, done: false });
});

setupForm("achievement-form", "achievement-input", function (text) {
  data.achievements.push({ id: createId(), text: text });
});

// ===== 5. 日記 =====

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

// --- ページを開いたときの表示 ---
if (data.diaryDraft !== null && data.diaryDraft !== data.diary) {
  // 前回「保存」を押さずに閉じた → 一時保存した文章を戻して、編集中にする
  diaryInput.value = data.diaryDraft;
  diaryWarning.textContent = "まだ保存ボタンを押していません";
  setDiaryEditing(true);
} else {
  // 保存済みの日記を表示する
  diaryInput.value = data.diary;
  // 何も保存していないときは、すぐ書き始められるようにする
  setDiaryEditing(data.diary === "");
}

// --- 入力するたびに、一時保存する ---
diaryInput.addEventListener("input", function () {
  data.diaryDraft = diaryInput.value;
  saveData();
});

// --- 「編集」ボタン：入力できるようにする ---
diaryEditButton.addEventListener("click", function () {
  setDiaryEditing(true);
  diaryInput.focus();
});

// --- 「保存」ボタン ---
diarySaveButton.addEventListener("click", function () {
  data.diary = diaryInput.value;
  data.diaryDraft = null; // 保存したので、一時保存は不要
  saveData();

  diaryWarning.textContent = "";  // 注意書きを消す
  setDiaryEditing(false);         // 入力できない状態に戻す

  // 「保存しました」を5秒だけ表示する
  diaryMessage.textContent = "保存しました";
  setTimeout(function () {
    diaryMessage.textContent = "";
  }, 5000);
});

// ===== 6. 最初の表示 =====
// ページを開いたとき、保存されているデータで画面を描く
renderAll();
