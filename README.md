# My Wikipedia

毎日20問に答えながら、7日間で自分の人物事典をつくるアプリです。

- 回答から人物事典と年表をつくります。
- 4日目は、友人が覚えている自分のエピソードを聞けます。
- 共有カードには、本人が選んだ抜粋だけを載せます。

## ビルド

Node.js 22以降で `npm run build` を実行すると、`dist/server/index.js` に Worker が生成されます。初期DBスキーマは `drizzle/0000_wikipedia.sql` です。

本番アプリを運用するには、D1を `DB` にバインドし、信頼できる認証ゲートウェイを通します。Workerはゲートウェイが付与する `oai-authenticated-user-id` を使います。直接公開する場合は、このヘッダーを外部リクエストから受け入れないようにしてください。

待ち時間なしで試せる [体験デモのソース](https://github.com/nalufurumi/my-wikipedia-demo) もあります。
