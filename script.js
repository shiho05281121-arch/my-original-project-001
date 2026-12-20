// ===== 追加・完了・削除ができる一覧（予定とToDoで共通） =====
//
// 「予定」と「ToDo」は動きが同じなので、同じ仕組みを使い回します。
// 引数には、HTMLに付けた id（名前）を渡します。
//   formId     : 入力フォーム
//   inputId    : 入力欄
//   listId     : 未完了の一覧
//   doneListId : 完了済の一覧
function setupChecklist(formId, inputId, listId, doneListId) {
  // 1. HTMLの部品を名前で探して、変数に入れる
  const form = document.getElementById(formId);
  const input = document.getElementById(inputId);
  const list = document.getElementById(listId);
  const doneList = document.getElementById(doneListId);

  // 2. 「追加」ボタンが押されたとき（フォームが送信されたとき）の動き
  form.addEventListener("submit", function (event) {
    // フォームの標準動作（ページの再読み込み）を止める
    event.preventDefault();

    // 入力された文字を取り出す（前後の空白は取り除く）
    const text = input.value.trim();

    // 何も入力されていなければ、何もしない
    if (text === "") {
      return;
    }

    // 3. 新しい行（li）を作って、未完了の一覧に足す
    const item = document.createElement("li");

    // チェックボックス：チェックすると完了済へ、外すと未完了へ移動する
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.addEventListener("change", function () {
      if (checkbox.checked) {
        doneList.appendChild(item); // 完了済の一覧へ移す
      } else {
        list.appendChild(item);     // 未完了の一覧へ戻す
      }
    });

    // 文字
    const label = document.createElement("span");
    label.textContent = text;

    // 削除ボタン：押されたら、この行を一覧から取り除く
    const deleteButton = document.createElement("button");
    deleteButton.type = "button";
    deleteButton.textContent = "削除";
    deleteButton.addEventListener("click", function () {
      item.remove();
    });

    item.appendChild(checkbox);
    item.appendChild(label);
    item.appendChild(deleteButton);
    list.appendChild(item);

    // 4. 入力欄を空にして、続けて入力できるようにする
    input.value = "";
    input.focus();
  });
}

// ===== 実際に動かす =====
setupChecklist("schedule-form", "schedule-input", "schedule-list", "schedule-done-list"); // 今日の予定
setupChecklist("todo-form", "todo-input", "todo-list", "todo-done-list");                 // ToDoリスト
