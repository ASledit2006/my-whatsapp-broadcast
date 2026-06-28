const { Client, LocalAuth } = require('whatsapp-web.js');
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const qrcodeLib = require('qrcode');
const os = require('os'); // 👈 සර්වර් එකේ OS එක මොකක්ද කියලා බලන්න ගත්තා

const app = express();
const server = http.createServer(app);
const io = new Server(server);
const PORT = process.env.PORT || 3000; // 👈 Render එකෙන් දෙන PORT එක ඔටෝ ගන්නවා

app.use(express.static('public'));

const activeClients = {};

// 🧠 Smart Chrome Path Selector
// Windows නම් ඔයාගේ Chrome එක ගනියි, Render (Linux) නම් Cloud එකේ තියෙන එක ඔටෝම පාවිච්චි කරයි.
const getPuppeteerConfig = () => {
    const isWindows = os.platform() === 'win32';
    
    const config = {
        headless: true,
        protocolTimeout: 0,
        args: [
            '--no-sandbox',
            '--disable-setuid-sandbox',
            '--disable-gpu',
            '--disable-extensions',
            '--disable-dev-shm-usage',
            '--no-first-run',
            '--no-default-browser-check',
            '--disable-web-security',
            '--disable-features=IsolateOrigins,site-per-process'
        ]
    };

    if (isWindows) {
        config.executablePath = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
    } else {
        // Cloud (Render/Linux) වලදී executablePath එක ඕනේ නැහැ, Puppeteer Buildpack එකෙන් ඒක බලාගන්නවා
        // හැබැයි Linux වලදී මේ args ටික අනිවාර්යයෙන්ම ඕනේ
        config.args.push('--disable-setuid-sandbox');
    }

    return config;
};

io.on('connection', (socket) => {
    console.log('🔗 අලුත් කනෙක්ෂන් එකක් ආවා.');

    socket.on('init_session', (storedSessionId) => {
        let sessionId = storedSessionId || 'cama_user_' + Date.now();
        socket.emit('session_created', sessionId);

        if (activeClients[sessionId]) {
            setupSocketEvents(socket, activeClients[sessionId], sessionId);
            if (activeClients[sessionId].isReady) {
                const myNumber = activeClients[sessionId].info ? activeClients[sessionId].info.wid.user : 'Unknown';
                console.log(`✅ [EXISTING SESSION] අංක +${myNumber} සහිත පරිශීලකයා නැවත සම්බන්ධ වුණා. (Session: ${sessionId})`);
                socket.emit('ready', { number: myNumber });
                socket.emit('status', `නියමයි! ඔයාගේ WhatsApp එක සම්බන්ධයි. [${myNumber}] 👑`);
            }
            return;
        }

        socket.emit('status', 'ඔයා වෙනුවෙන් අලුත් බොට් සෙෂන් එකක් සූදානම් කරමින්... 🔄');

        // ⚡ අපේ අලුත් Smart Config එක මෙතනට දැම්මා
        const userClient = new Client({
            authStrategy: new LocalAuth({ clientId: sessionId }),
            puppeteer: getPuppeteerConfig()
        });

        userClient.isReady = false;
        activeClients[sessionId] = userClient;

        setupSocketEvents(socket, userClient, sessionId);
        userClient.initialize().catch(err => console.log(`[${sessionId}] Init error:`, err.message));
    });
});

function setupSocketEvents(socket, userClient, sessionId) {
    userClient.removeAllListeners('qr');
    userClient.removeAllListeners('ready');
    userClient.removeAllListeners('auth_failure');

    userClient.on('qr', (qr) => {
        userClient.isReady = false;
        qrcodeLib.toDataURL(qr, (err, url) => {
            if (!err) {
                socket.emit('qr', url);
                socket.emit('status', 'කරුණාකර QR කෝඩ් එක ස්කෑන් කරන්න නැතහොත් දුරකථන අංකය ඇතුළත් කරන්න.');
            }
        });
    });

    socket.removeAllListeners('request_pairing_code');
    socket.on('request_pairing_code', async (phoneNumber) => {
        try {
            socket.emit('status', 'WhatsApp වෙතින් කෝඩ් එකක් ඉල්ලමින් පවතී... ⏳');
            const cleanNumber = phoneNumber.replace(/[^0-9]/g, '');
            
            if (userClient.pupPage) {
                const code = await userClient.requestPairingCode(cleanNumber);
                socket.emit('pairing_code', code);
                socket.emit('status', 'මෙන්න ඔයාගේ කෝඩ් එක! ෆෝන් එකට කෝඩ් එක දමා Ready වන තෙක් බලා සිටින්න.');
                console.log(`🔑 [PAIRING CODE] +${cleanNumber} සඳහා කෝඩ් එක ලබාගත්තා: ${code}`);
            } else {
                setTimeout(async () => {
                    try {
                        const code = await userClient.requestPairingCode(cleanNumber);
                        socket.emit('pairing_code', code);
                        socket.emit('status', 'මෙන්න ඔයාගේ කෝඩ් එක! ෆෝන් එකට කෝඩ් එක දමා Ready වන තෙක් බලා සිටින්න.');
                    } catch(e) {
                        socket.emit('status', 'සර්වර් එක සූදානම් වෙමින් පවතී. කරුණාකර නැවත උත්සාහ කරන්න.');
                    }
                }, 2000);
            }
        } catch (err) {
            socket.emit('status', 'කෝඩ් එක ලබාගැනීමට නොහැකි වුණා: ' + err.message);
        }
    });

    userClient.on('ready', () => {
        userClient.isReady = true;
        const myNumber = userClient.info ? userClient.info.wid.user : 'Unknown';
        console.log(`🔥 [BOT READY] අලුත් ලොගින් එකක් සාර්ථකයි! අංකය: +${myNumber} (Session: ${sessionId})`);
        socket.emit('ready', { number: myNumber });
        socket.emit('status', `නියමයි! ඔයාගේ WhatsApp එක සාර්ථකව සම්බන්ධයි. [${myNumber}] 👑`);
    });

    userClient.on('auth_failure', () => {
        console.log(`❌ [AUTH FAILURE] ලොගින් වීමට නොහැකි වුණා. (Session: ${sessionId})`);
        socket.emit('status', 'ලොගින් වෙන්න බැරි වුණා. කරුණාකර පිටුව Refresh කර නැවත උත්සාහ කරන්න.');
    });

    socket.removeAllListeners('start_sending');
    socket.on('start_sending', async (data) => {
        if (!userClient.isReady) return;

        const { message, delay } = data;
        const delayMs = delay * 1000;
        const currentNumber = userClient.info ? userClient.info.wid.user : 'Unknown';

        console.log(`🚀 [BROADCAST START] +${currentNumber} විසින් මැසේජ් එකක් යැවීම ආරම්භ කළා.`);

        try {
            socket.emit('status', 'ඔයාගේ චැට් ලිස්ට් එක පරික්ෂා කරමින් පවතී...');
            const chats = await userClient.getChats();
            const groups = chats.filter(chat => chat.isGroup);
            
            socket.emit('status', `ඔයාගේ ගෘප් ${groups.length}ක් හම්බුණා! වැඩේ පටන් ගන්නවා...`);
            socket.emit('log', { type: 'info', text: `මුළු ගෘප් ගණන: ${groups.length}` });

            const myId = userClient.info.wid._serialized;
            let currentCount = 0;

            for (const group of groups) {
                currentCount++;
                let canSend = true;
                const groupName = group.name || "නමක් නොමැති සමූහයක්";

                socket.emit('progress', { current: currentCount, total: groups.length });

                if (group.groupMetadata) {
                    const isParticipant = group.groupMetadata.participants.some(p => p.id._serialized === myId);
                    if (!isParticipant) {
                        socket.emit('log', { type: 'error', text: `Skip කරා (ඔයාව ඉවත් කර ඇත): ${groupName}` });
                        continue;
                    }
                } else {
                    socket.emit('log', { type: 'error', text: `Skip කරා (ක්රියාත්මක නොවන සමූහයක්): ${groupName}` });
                    continue;
                }

                if (group.groupMetadata.announce) {
                    const isAdmin = group.groupMetadata.participants.some(p => p.id._serialized === myId && (p.isAdmin || p.isSuperAdmin));
                    if (!isAdmin) {
                        socket.emit('log', { type: 'error', text: `Skip කරා (Only Admin): ${groupName}` });
                        canSend = false;
                    } else {
                        socket.emit('log', { type: 'info', text: `👑 ඔයා ඇඩ්මින් (Only Admin වුණත් යවනවා): ${groupName}` });
                    }
                }

                if (!canSend) continue;

                socket.emit('status', `මැසේජ් එක යවනවා: ${groupName}`);
                
                try {
                    await userClient.sendMessage(group.id._serialized, message);
                    socket.emit('log', { type: 'success', text: `✅ සාර්ථකව යැවුණා: ${groupName}` });
                } catch (err) {
                    socket.emit('log', { type: 'error', text: `❌ යැවීමට නොහැකි වුණා: ${groupName}` });
                }

                if (currentCount < groups.length) {
                    socket.emit('status', `මීළඟ ගෘප් එකට යාමට පෙර තත්පර ${delay}ක් රැඳී සිටී...`);
                    await new Promise(resolve => setTimeout(resolve, delayMs));
                }
            }
            
            socket.emit('status', 'වැඩේ සාර්ථකව ඉවරයි! 🎉');
            socket.emit('log', { type: 'info', text: '🎉 සෙටින් එක සාර්ථකව අවසන් වුණා!' });
            console.log(`✅ [BROADCAST END] +${currentNumber} ගේ මැසේජ් යැවීම අවසන් වුණා.`);
            
        } catch (error) {
            socket.emit('status', 'වැරදීමක් වුණා: ' + error.message);
            socket.emit('log', { type: 'error', text: 'Error: ' + error.message });
        }
    });

    socket.removeAllListeners('logout_user');
    socket.on('logout_user', async () => {
        const currentNumber = userClient.info ? userClient.info.wid.user : 'Unknown';
        console.log(`🚪 [LOGOUT] +${currentNumber} පද්ධතියෙන් ඉවත් වුණා.`);
        
        socket.emit('status', 'ලොග් අවුට් වෙමින් පවතී, මදක් රැඳී සිටින්න...');
        try {
            await userClient.logout();
            await userClient.destroy();
        } catch (e) {}
        delete activeClients[sessionId];
        socket.emit('logged_out');
    });
}

server.listen(PORT, () => {
    console.log(`🚀 සර්වර් එක ලෑස්තියි මචන්! Port: ${PORT}`);
});