// Supabase の設定
//
// 手順は docs/setup-supabase.md を見てください。
// Supabase のプロジェクトを作ったら、次の2つを書き換えます。
//   SUPABASE_URL      : プロジェクトの URL（https://xxxx.supabase.co の形）
//   SUPABASE_ANON_KEY : 「anon」「public」と書かれた公開用のキー
//
// ※ 「service_role」と書かれたキーは、絶対にここへ書かないでください。
//    （anon キーは、画面側で使う前提の公開用キーです。データは「本人だけが見られる」
//      ルール（RLS）で守られているので、GitHub に載っていても大丈夫です）
//
// 両方が空のままのときは、ログインなしで、このブラウザの中だけに保存して動きます。
window.HIBI_CONFIG = {
  SUPABASE_URL: "https://zroziylzbaloqthqlhtp.supabase.co",
  SUPABASE_ANON_KEY: "sb_publishable_l8aZUHvZ3M0lBuJZQUw9GA_BsX8xfix"
};

