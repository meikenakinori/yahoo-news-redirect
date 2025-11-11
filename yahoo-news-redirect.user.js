// ==UserScript==
// @name         Yahoo News Pickup to Article Redirector
// @namespace    http://tampermonkey.net/
// @version      2.2
// @description  Replace Yahoo News pickup links with direct article links from RSS (All Categories) - with visual status indicator and SPA navigation support
// @author       You
// @match        https://news.yahoo.co.jp/*
// @grant        GM_xmlhttpRequest
// @connect      news.yahoo.co.jp
// ==/UserScript==

(function() {
    'use strict';

    // 所有分類的RSS映射
    const RSS_FEEDS = {
        'top-picks': 'https://news.yahoo.co.jp/rss/topics/top-picks.xml',
        'entertainment': 'https://news.yahoo.co.jp/rss/topics/entertainment.xml',
        'sports': 'https://news.yahoo.co.jp/rss/topics/sports.xml',
        'business': 'https://news.yahoo.co.jp/rss/topics/business.xml',
        'domestic': 'https://news.yahoo.co.jp/rss/topics/domestic.xml',
        'it': 'https://news.yahoo.co.jp/rss/topics/it.xml',
        'local': 'https://news.yahoo.co.jp/rss/topics/local.xml',
        'world': 'https://news.yahoo.co.jp/rss/topics/world.xml',
        'science': 'https://news.yahoo.co.jp/rss/topics/science.xml'
    };

    // 頁面路徑到RSS的映射
    const CATEGORY_MAP = {
        '/': 'top-picks',
        '/categories/entertainment': 'entertainment',
        '/categories/sports': 'sports',
        '/categories/business': 'business',
        '/categories/domestic': 'domestic',
        '/categories/it': 'it',
        '/categories/local': 'local',
        '/categories/world': 'world',
        '/categories/science': 'science'
    };

    // 全局連結映射表
    const globalLinkMap = new Map();
    let loadedFeeds = 0;
    let currentLoadedCategory = null;

    // 檢測當前頁面分類
    function getCurrentCategory() {
        const path = window.location.pathname;

        // 先檢查具體的分類路徑
        if (path.startsWith('/categories/')) {
            for (const [key, value] of Object.entries(CATEGORY_MAP)) {
                if (key !== '/' && (path === key || path.startsWith(key))) {
                    return value;
                }
            }
        }

        // 如果是根路徑或沒有匹配到，返回主頁
        if (path === '/' || path === '') {
            return 'top-picks';
        }

        return 'top-picks'; // 默認主頁
    }

    // 獲取並解析單個RSS
    function fetchRSS(feedName, rssUrl) {
        return new Promise((resolve, reject) => {
            GM_xmlhttpRequest({
                method: 'GET',
                url: rssUrl,
                onload: function(response) {
                    try {
                        const parser = new DOMParser();
                        const xmlDoc = parser.parseFromString(response.responseText, 'text/xml');
                        const items = xmlDoc.querySelectorAll('item');
                        let count = 0;

                        items.forEach(item => {
                            const linkElement = item.querySelector('link');
                            const commentsElement = item.querySelector('comments');

                            if (linkElement && commentsElement) {
                                const pickupUrl = linkElement.textContent.trim();
                                const commentsUrl = commentsElement.textContent.trim();

                                const pickupMatch = pickupUrl.match(/\/pickup\/(\d+)/);
                                if (pickupMatch) {
                                    const pickupId = pickupMatch[1];
                                    const articleUrl = commentsUrl.replace(/\/comments$/, '');
                                    globalLinkMap.set(pickupId, articleUrl);
                                    count++;
                                }
                            }
                        });

                        console.log(`Yahoo News [${feedName}]: Loaded ${count} mappings`);
                        resolve(count);
                    } catch (error) {
                        console.error(`Yahoo News [${feedName}]: Parse error:`, error);
                        reject(error);
                    }
                },
                onerror: function(error) {
                    console.error(`Yahoo News [${feedName}]: Fetch error:`, error);
                    reject(error);
                }
            });
        });
    }

    // 加載RSS源（優先加載當前分類，然後加載其他分類）
    async function loadRSSFeeds() {
        const currentCategory = getCurrentCategory();
        const currentRss = RSS_FEEDS[currentCategory];

        // 顯示 loading 狀態
        updateStatusIndicator('loading');

        // 優先加載當前分類的RSS
        if (currentRss) {
            console.log(`Yahoo News: Loading current category [${currentCategory}]`);
            await fetchRSS(currentCategory, currentRss);
            currentLoadedCategory = currentCategory;

            // 使用 setTimeout 確保 DOM 完全加載後再替換
            setTimeout(() => {
                replaceLinks(globalLinkMap);
            }, 100);
        }

        // 後台加載其他分類的RSS（這樣切換分類時已經有數據了）
        const otherFeeds = Object.entries(RSS_FEEDS).filter(([name]) => name !== currentCategory);

        // 異步加載其他分類，每加載完一個就嘗試替換連結
        Promise.all(otherFeeds.map(([name, url]) =>
            fetchRSS(name, url).then(() => {
                // 每次加載完新的 RSS，都嘗試替換頁面上的連結
                replaceLinks(globalLinkMap);
            }).catch(err => {
                // 靜默處理錯誤，不影響主要功能
            })
        )).then(() => {
            console.log(`Yahoo News: All feeds loaded. Total ${globalLinkMap.size} article mappings`);
        });

        // 監聽DOM變化
        observeDOMChanges(globalLinkMap);
    }

    // 處理分類變化
    async function handleCategoryChange() {
        const newCategory = getCurrentCategory();

        // 如果分類沒有改變，不做處理
        if (newCategory === currentLoadedCategory) {
            return;
        }

        console.log(`Yahoo News: Category changed from [${currentLoadedCategory}] to [${newCategory}]`);
        currentLoadedCategory = newCategory;

        const newRss = RSS_FEEDS[newCategory];
        if (!newRss) return;

        // 顯示 loading 狀態
        updateStatusIndicator('loading');

        // 如果該分類的 RSS 還沒加載過，優先加載它
        console.log(`Yahoo News: Loading category [${newCategory}]`);
        await fetchRSS(newCategory, newRss);

        // 替換連結
        setTimeout(() => {
            replaceLinks(globalLinkMap);
        }, 100);
    }

    // 初始化
    if (document.readyState === 'loading') {
        // DOM 還沒加載完成，等待 DOMContentLoaded 事件
        document.addEventListener('DOMContentLoaded', loadRSSFeeds);
    } else {
        // DOM 已經加載完成，直接執行
        loadRSSFeeds();
    }

    // 監聽頁面顯示事件（包括從 bfcache 恢復的情況）
    window.addEventListener('pageshow', function(event) {
        // 如果頁面是從 bfcache 恢復的，重新替換連結
        if (event.persisted) {
            console.log('Yahoo News: Page restored from bfcache, re-replacing links');
            updateStatusIndicator('loading');

            // 稍微延遲一下確保 DOM 完全恢復
            setTimeout(() => {
                if (globalLinkMap.size > 0) {
                    replaceLinks(globalLinkMap);
                }
            }, 100);
        }
    });

    // 監聽 URL 變化（用於 SPA 導航）
    let lastUrl = location.href;

    // 監聽 popstate 事件（瀏覽器前進/後退按鈕）
    window.addEventListener('popstate', function() {
        if (location.href !== lastUrl) {
            lastUrl = location.href;
            handleCategoryChange();
        }
    });

    // 攔截 pushState 和 replaceState（用於檢測 SPA 導航）
    const originalPushState = history.pushState;
    const originalReplaceState = history.replaceState;

    history.pushState = function() {
        originalPushState.apply(this, arguments);
        if (location.href !== lastUrl) {
            lastUrl = location.href;
            handleCategoryChange();
        }
    };

    history.replaceState = function() {
        originalReplaceState.apply(this, arguments);
        if (location.href !== lastUrl) {
            lastUrl = location.href;
            handleCategoryChange();
        }
    };

    // 使用 MutationObserver 監聽 URL 變化（作為後備方案）
    const titleElement = document.querySelector('title');
    if (titleElement) {
        const urlObserver = new MutationObserver(function() {
            if (location.href !== lastUrl) {
                lastUrl = location.href;
                handleCategoryChange();
            }
        });

        urlObserver.observe(titleElement, {
            childList: true,
            subtree: true
        });
    }

    // 創建或更新狀態指示器
    function updateStatusIndicator(status) {
        // 先嘗試移動版的 logo，再嘗試電腦版的 logo
        const logo = document.querySelector('#yjsmhSLogo') || document.querySelector('#mhLogo');
        if (!logo) return;

        const parent = logo.parentElement;
        if (!parent) return;

        // 確保父容器是相對定位
        parent.style.position = 'relative';

        let indicator = document.getElementById('yahoo-news-redirect-status');

        if (!indicator) {
            indicator = document.createElement('span');
            indicator.id = 'yahoo-news-redirect-status';
            indicator.style.cssText = `
                position: absolute;
                right: -25px;
                top: 50%;
                transform: translateY(-50%);
                display: inline-block;
                line-height: 0;
            `;
            parent.appendChild(indicator);
        }

        if (status === 'loading') {
            // 旋轉的載入圖標
            indicator.innerHTML = `
<svg width="28" height="28" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
    <circle cx="12" cy="12" r="10" stroke="#E0E0E0" stroke-width="3"/>
    <path d="M12 2 A10 10 0 0 1 22 12" stroke="#2196F3" stroke-width="3" stroke-linecap="round">
        <animateTransform attributeName="transform" type="rotate" from="0 12 12" to="360 12 12" dur="1s" repeatCount="indefinite"/>
    </path>
</svg>
            `;
            indicator.title = '正在替換連結...';
        } else if (status === 'done') {
            // 綠色勾號圖標（帶圓形背景）
            indicator.innerHTML = `
<svg width="28" height="28" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
    <circle cx="12" cy="12" r="11" fill="#4CAF50" stroke="#2E7D32" stroke-width="1"/>
    <path d="M7 12L10.5 15.5L17 9" stroke="white" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
            `;
            indicator.title = '所有連結已替換完成';
        }
    }

    function replaceLinks(linkMap) {
        // 只查找還沒被替換或檢查過的 pickup 連結
        const links = document.querySelectorAll('a[href*="/pickup/"]:not([data-replaced]):not([data-checked])');
        let replacedCount = 0;

        links.forEach(link => {
            const href = link.getAttribute('href');
            const pickupMatch = href.match(/\/pickup\/(\d+)/);

            if (pickupMatch) {
                const pickupId = pickupMatch[1];
                const articleUrl = linkMap.get(pickupId);

                if (articleUrl) {
                    link.setAttribute('href', articleUrl);
                    link.setAttribute('data-original-href', href);
                    link.setAttribute('data-replaced', 'true');
                    replacedCount++;
                } else {
                    // 即使沒找到映射，也標記為已檢查，避免重複查詢
                    link.setAttribute('data-checked', 'true');
                }
            }
        });

        if (replacedCount > 0) {
            console.log('Yahoo News: Replaced', replacedCount, 'links');
        }

        // 檢查是否還有未處理的 pickup 連結
        const remainingLinks = document.querySelectorAll('a[href*="/pickup/"]:not([data-replaced]):not([data-checked])');
        if (remainingLinks.length === 0) {
            updateStatusIndicator('done');
        }
    }

    function observeDOMChanges(linkMap) {
        const observer = new MutationObserver(function(mutations) {
            mutations.forEach(function(mutation) {
                mutation.addedNodes.forEach(function(node) {
                    if (node.nodeType === 1) { // Element node
                        // 檢查新增的節點是否包含 pickup 連結
                        if (node.tagName === 'A' && node.href && node.href.includes('/pickup/')) {
                            const pickupMatch = node.href.match(/\/pickup\/(\d+)/);
                            if (pickupMatch && !node.getAttribute('data-replaced') && !node.getAttribute('data-checked')) {
                                const pickupId = pickupMatch[1];
                                const articleUrl = linkMap.get(pickupId);
                                if (articleUrl) {
                                    node.setAttribute('href', articleUrl);
                                    node.setAttribute('data-original-href', node.href);
                                    node.setAttribute('data-replaced', 'true');
                                } else {
                                    node.setAttribute('data-checked', 'true');
                                }
                            }
                        }
                        // 檢查子節點
                        const childLinks = node.querySelectorAll('a[href*="/pickup/"]:not([data-replaced]):not([data-checked])');
                        childLinks.forEach(link => {
                            const pickupMatch = link.href.match(/\/pickup\/(\d+)/);
                            if (pickupMatch) {
                                const pickupId = pickupMatch[1];
                                const articleUrl = linkMap.get(pickupId);
                                if (articleUrl) {
                                    link.setAttribute('href', articleUrl);
                                    link.setAttribute('data-original-href', link.href);
                                    link.setAttribute('data-replaced', 'true');
                                } else {
                                    link.setAttribute('data-checked', 'true');
                                }
                            }
                        });
                    }
                });
            });
        });

        observer.observe(document.body, {
            childList: true,
            subtree: true
        });
    }

})();
