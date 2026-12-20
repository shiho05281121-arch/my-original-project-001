// ===== 今日の予定：追加・完了・削除 =====

// 1. HTMLの部品を名前で探して、変数に入れる
const scheduleForm = document.getElementById("schedule-form");         // 入力フォーム
const scheduleInput = document.getElementById("schedule-input");       // 入力欄
const scheduleList = document.getElementById("schedule-list");         // 未完了の一覧
const scheduleDoneList = document.getElementById("schedule-done-list"); // 完了済の一覧

// 2. 「追加」ボタンが押されたとき（フォームが送信されたとき）の動き
scheduleForm.addEventListener("submit", function (event) {
  // フォームの標準動作（ページの再読み込み）を止める
  event.preventDefault();

  // 入力された文字を取り出す（前後の空白は取り除く）
  const text = scheduleInput.value.trim();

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
      scheduleDoneList.appendChild(item);  // 完了済の一覧へ移す
    } else {
      scheduleList.appendChild(item);      // 未完了の一覧へ戻す
    }
  });

  // 予定の文字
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
  scheduleList.appendChild(item);

  // 4. 入力欄を空にして、続けて入力できるようにする
  scheduleInput.value = "";
  scheduleInput.focus();
});
