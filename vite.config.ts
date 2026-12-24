import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

// 1つのHTMLファイルにまとめる。サーバーなしで開ける。
export default defineConfig({
  base: './',
  plugins: [viteSingleFile()],
});
