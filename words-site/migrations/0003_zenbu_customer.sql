-- 單字站帳號綁定官網（Zenbu）會員編號：學員在官網改 Email 後，用會員編號找回原本的帳號與學習紀錄。
-- 老師名單、手動白名單的帳號沒有會員編號，維持 NULL，照舊用 Email 對應。
ALTER TABLE `users` ADD COLUMN `zenbu_customer_id` text;
CREATE UNIQUE INDEX `users_zenbu_customer` ON `users` (`zenbu_customer_id`) WHERE `zenbu_customer_id` IS NOT NULL;
