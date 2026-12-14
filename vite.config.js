import { defineConfig } from 'vite'  // サイトの開発や公開用の組み立てを手伝うViteの設定

// 読み込むファイルの場所を今のページから指定し、GitHub Pagesの「/step-ranking/」でも開けるようにします。
export default defineConfig({ base: './' })
