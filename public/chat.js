const token = localStorage.getItem("token");

if (!token) {
    window.location.href = "/login.html";
}

const socket = io({
    auth: {
        token: token
    }
});

const messageInput = document.getElementById("messageInput");
const messages = document.getElementById("messages");
const userList = document.getElementById("userList");
const chatHeader = document.getElementById("chatHeader");
const chatStatus = document.getElementById("chatStatus");
const typingIndicator = document.getElementById("typingIndicator");
const usernameDisplay = document.getElementById("usernameDisplay");

let selectedUser = null;
let selectedGroup = null;
let historyRequest = 0;
let historyPending = false;
let pendingMessages = [];
let renderedIds = new Set();
let contacts = [];
let allUsers = [];
let contactsLoaded = false;
let removedContacts = new Set();
const chatOptions = document.getElementById("chatOptions");
const clearChatBtn = document.getElementById("clearChatBtn");
const deleteContactBtn = document.getElementById("deleteContactBtn");
const groups = new Map();
const ownAvatar = document.getElementById("selfAvatar");
const headerAvatar = document.getElementById("chatAvatar");
const defaultHeaderIcon = headerAvatar.firstElementChild.cloneNode(true);
const photoInput = document.getElementById("profilePhotoInput");
const photoCache = new Map();
const receiptStates = new Map();
const readsRequested = new Set();
let readTimer;

// =========================
// GET LOGGED-IN USER
// =========================

const username = localStorage.getItem("username");

if (!username) {
window.location.href = "/login.html";
}

// Display username
if (usernameDisplay) {
usernameDisplay.textContent = username;
}

// =========================
// CONNECT TO CHAT
// =========================

socket.on("connect", () => {
    console.log("Connected to Socket.IO");
    socket.emit("joinChat");
    syncPendingDirectMessages();
    refreshGroups();
    if (selectedGroup) loadConversation("loadGroupChat", { groupId: selectedGroup });
    else if (selectedUser) loadConversation("loadPrivateChat", { receiver: selectedUser });
});

socket.on("connect_error", (error) => {
    console.error("Socket connection error:", error.message);
});

// =========================
// SEND MESSAGE
// =========================

function sendMessage() {


const message = messageInput.value.trim();

if (selectedGroup) {
    sendGroupText(message);
    return;
}

if (selectedUser === null) {

    alert("Please select a user");
    return;

}

if (message === "") {
    return;
}

const chatData = {

    
    receiver: selectedUser,
    message: message

};

socket.emit(
    "chatMessage",
    chatData
);

messageInput.value = "";

// Stop typing
socket.emit("typing", {

    username: username,
    receiver: selectedUser,
    typing: false

});


}

// =========================
// ENTER KEY TO SEND
// =========================

messageInput.addEventListener("keydown", (event) => {


if (event.key === "Enter") {

    event.preventDefault();

    sendMessage();

}


});

// =========================
// TYPING DETECTION
// =========================

messageInput.addEventListener(
"input",
() => {


    if (selectedUser === null) {
        return;
    }

    socket.emit("typing", {

        username: username,
        receiver: selectedUser,
        typing: messageInput.value.trim() !== ""

    });

}


);

// =========================
// RECEIVE TYPING
// =========================

socket.on(
"typing",
(data) => {


    if (
        data.receiver === username &&
        data.username === selectedUser
    ) {

        if (data.typing) {

            typingIndicator.textContent =
                data.username + " is typing...";

        } else {

            typingIndicator.textContent = "";

        }

    }

}


);

// =========================
// CREATE MESSAGE
// =========================

function displayMessage(chatData) {
    if (chatData._id && renderedIds.has(chatData._id)) return;
    if (chatData._id) renderedIds.add(chatData._id);


const messageElement =
    document.createElement("div");

messageElement.classList.add("message");

const isSent =
    chatData.username === username;

messageElement.classList.add(
    isSent ? "sent" : "received"
);



// Message text
const textElement = document.createElement("div");

textElement.textContent = chatData.message || "";

if (chatData.message) {
    // Text is appended once below with the message metadata.
}

// FILE ATTACHMENT
if (chatData.attachment && chatData.attachment.url) {

    const attachment = chatData.attachment;

    const fileCard = document.createElement("div");
    fileCard.classList.add("file-card");

    const fileIcon = document.createElement("span");
    fileIcon.textContent = attachment.mimeType?.startsWith("image/")
        ? "🖼️"
        : "📄";

    const fileInfo = document.createElement("div");

    const fileName = document.createElement("strong");
    fileName.textContent = attachment.originalName || "Attached file";

    const fileSize = document.createElement("small");
    fileSize.textContent =
        `${(attachment.size / 1024).toFixed(1)} KB`;

    const downloadBtn = document.createElement("button");
    downloadBtn.textContent = "⬇ Download";
    downloadBtn.type = "button";

    downloadBtn.addEventListener("click", async () => {
        try {
            const response = await fetch(
                `/api/files/${chatData._id}`,
                {
                    headers: {
                        Authorization: `Bearer ${token}`
                    }
                }
            );

            if (!response.ok) {
                throw new Error("Download failed");
            }

            const blob = await response.blob();
            const objectUrl = URL.createObjectURL(blob);

            const link = document.createElement("a");
            link.href = objectUrl;
            link.download = attachment.originalName || "download";
            document.body.appendChild(link);
            link.click();
            link.remove();

            URL.revokeObjectURL(objectUrl);

        } catch (error) {
            console.error(error);
            alert("Unable to download file");
        }
    });

    fileInfo.appendChild(fileName);
    fileInfo.appendChild(fileSize);
    fileInfo.appendChild(downloadBtn);

    fileCard.appendChild(fileIcon);
    fileCard.appendChild(fileInfo);

    // Image preview
    if (attachment.mimeType?.startsWith("image/")) {
        const image = document.createElement("img");
        image.alt = attachment.originalName || "Shared image";
        image.classList.add("chat-image");

        fetch(`/api/files/${chatData._id}`, {
            headers: {
                Authorization: `Bearer ${token}`
            }
        })
        .then(response => {
            if (!response.ok) throw new Error("Image loading failed");
            return response.blob();
        })
        .then(blob => {
            const objectUrl = URL.createObjectURL(blob);
            image.src = objectUrl;
            image.onload = () => URL.revokeObjectURL(objectUrl);
        })
        .catch(error => console.error("Image preview error:", error));

        fileCard.appendChild(image);
    }

    messageElement.appendChild(fileCard);
}



// Time
const timeElement =
    document.createElement("small");

if (chatData.createdAt) {

    const time =
        new Date(
            chatData.createdAt
        ).toLocaleTimeString([], {

            hour: "2-digit",
            minute: "2-digit"

        });

    timeElement.textContent = time;

}


const metaElement = document.createElement("div");
metaElement.classList.add("message-meta");

metaElement.appendChild(timeElement);

if (isSent) {
    const status = document.createElement("span");
    status.className = "message-status";
    if (!chatData.groupId) {
        status.dataset.messageId = chatData._id;
        const persisted = chatData.readAt ? "read" : chatData.deliveredAt ? "delivered" : "sent";
        const cached = receiptStates.get(chatData._id);
        setTick(status, receiptRank(cached) > receiptRank(persisted) ? cached : persisted);
    } else {
        setTick(status, "sent");
    }
    metaElement.appendChild(status);
} else if (!chatData.groupId && chatData._id && !chatData.readAt) {
    messageElement.dataset.unreadDirect = chatData._id;
}

if (chatData.groupId && !isSent) {
    const senderLabel = document.createElement("strong");
    senderLabel.className = "group-sender";
    senderLabel.textContent = chatData.username;
    messageElement.appendChild(senderLabel);
}
if (chatData.message) messageElement.appendChild(textElement);
messageElement.appendChild(metaElement);
messages.appendChild(messageElement);

messages.scrollTop =
    messages.scrollHeight;
checkVisibleMessages();

}



// =========================
// RECEIVE PRIVATE MESSAGE
// =========================

socket.on("privateMessage", message => {
    if (message.receiver === username && message.username !== username) {
        reportDirectReceipts([message._id], "delivered");
    }
    showDirectMessage(message);
});

function showDirectMessage(message) {
    const matchesChat =
        (message.username === username && message.receiver === selectedUser) ||
        (message.username === selectedUser && message.receiver === username);
    if (matchesChat) showIncoming(message);
}

function receiptRank(state) {
    return ["sent", "delivered", "read"].indexOf(state);
}

function setTick(element, state) {
    const label = { sent: "Sent", delivered: "Delivered", read: "Read" }[state];
    element.textContent = state === "sent" ? "✓" : "✓✓";
    element.classList.toggle("is-read", state === "read");
    element.title = label;
    element.setAttribute("role", "img");
    element.setAttribute("aria-label", label);
}

socket.on("directReceiptUpdated", ({ id, state }) => {
    if (receiptRank(state) <= receiptRank(receiptStates.get(id))) return;
    receiptStates.set(id, state);
    const badge = messages.querySelector(`.message-status[data-message-id="${id}"]`);
    if (badge && receiptRank(state) > receiptRank(badge.title.toLowerCase())) setTick(badge, state);
});

async function reportDirectReceipts(ids, state) {
    if (!socket.connected || !ids.length) return false;
    try {
        const result = await socket.timeout(8000).emitWithAck("directReceipt", { ids, state });
        return Boolean(result?.ok);
    } catch {
        return false;
    }
}

async function syncPendingDirectMessages() {
    try {
        while (socket.connected) {
            const result = await socket.timeout(8000).emitWithAck("pendingDirectMessages");
            if (!result?.ok || !result.messages.length) return;
            // The history query, not the delivery replay, controls which messages are visible.
            const saved = await reportDirectReceipts(result.messages.map(message => message._id), "delivered");
            if (!saved || result.messages.length < 100) return;
        }
    } catch {
        // The next connection retries messages that still have no delivery receipt.
    }
}

// Read means the incoming bubble was visible in the focused conversation.
function checkVisibleMessages() {
    clearTimeout(readTimer);
    readTimer = setTimeout(async () => {
        const drawer = document.getElementById("conversations");
        if (!selectedUser || historyPending || document.hidden || !document.hasFocus() ||
            drawer?.classList.contains("mobile-open")) return;

        const viewport = messages.getBoundingClientRect();
        const ids = [];
        for (const bubble of messages.querySelectorAll("[data-unread-direct]")) {
            const id = bubble.dataset.unreadDirect;
            if (readsRequested.has(id)) continue;
            const rect = bubble.getBoundingClientRect();
            const visible = Math.min(rect.bottom, viewport.bottom) - Math.max(rect.top, viewport.top);
            if (visible < Math.min(rect.height / 2, 32)) continue;

            readsRequested.add(id);
            ids.push(id);
            if (ids.length === 100) break;
        }

        if (!ids.length) return;
        if (!(await reportDirectReceipts(ids, "read"))) {
            for (const id of ids) readsRequested.delete(id);
        } else if (ids.length === 100) {
            checkVisibleMessages();
        }
    }, 40);
}

messages.addEventListener("scroll", checkVisibleMessages, { passive: true });
window.addEventListener("focus", checkVisibleMessages);
document.addEventListener("visibilitychange", checkVisibleMessages);

// =========================
// USER LIST
// =========================

socket.on("userList", users => {
    allUsers = users;
    renderContacts();
});

async function loadContacts() {
    userList.textContent = "Loading contacts…";
    try {
        const response = await fetch("/api/contacts", {
            headers: { Authorization: `Bearer ${token}` },
            cache: "no-store",
            signal: AbortSignal.timeout(8000)
        });

        if (!response.ok) {
            const message = response.status === 404
                ? "Restart the chat server, then retry."
                : "Could not load contacts.";
            throw new Error(message);
        }

        // Load contacts and removals together so deleted names never flash on login.
        const data = await response.json();
        allUsers = data.users;
        data.removedContacts.forEach(contact => removedContacts.add(contact));
        contactsLoaded = true;
        if (removedContacts.has(selectedUser)) closeRemovedContact();
        renderContacts();
    } catch (error) {
        contactsLoaded = false;
        const notice = document.createElement("p");
        notice.textContent = error.message || "Could not load contacts.";
        const retry = document.createElement("button");
        retry.type = "button";
        retry.className = "new-group";
        retry.textContent = "Retry";
        retry.addEventListener("click", loadContacts);
        userList.replaceChildren(notice, retry);
    }
}

function renderContacts() {
    if (!contactsLoaded) return;

    // Presence updates still include everyone; filter out personal removals each time.
    contacts = allUsers.filter(user => user.username !== username && !removedContacts.has(user.username));
    paintAvatar(ownAvatar, allUsers.find(user => user.username === username) || { username });
    if (selectedUser) updateHeaderPhoto();
    userList.replaceChildren();
    for (const user of contacts) {
        const item = document.createElement("button");
        item.type = "button";
        item.className = "user-item contact-option";
        item.dataset.username = user.username;
        item.classList.toggle("active", selectedUser === user.username);
        const status = user.online ? "Online" : "Offline";
        addConversationLabel(item, user.username, status, user.online ? "online" : "offline", user);
        item.addEventListener("click", () => {
            if (selectedUser !== user.username || selectedGroup) messageInput.value = "";
            selectedUser = user.username;
            selectedGroup = null;
            updateChatOptions();
            fileBtn.hidden = false;
            chatHeader.textContent = user.username;
            updateHeaderPhoto();
            chatStatus.textContent = status;
            document.querySelectorAll("#userList .user-item").forEach(el => el.classList.toggle("active", el === item));
            renderGroups();
            document.querySelector(".sidebar").classList.remove("mobile-open");
            loadConversation("loadPrivateChat", { receiver: selectedUser });
        });
        userList.appendChild(item);
    }
    if (!contacts.length) userList.textContent = "No contacts to show.";
    filterContacts();
}

// These actions apply to an open one-to-one chat, not to groups.
function updateChatOptions() {
    chatOptions.open = false;
    chatOptions.hidden = !selectedUser;
}

document.addEventListener("click", event => {
    if (chatOptions.open && !chatOptions.contains(event.target)) chatOptions.open = false;
});

chatOptions.addEventListener("keydown", event => {
    if (event.key === "Escape" && chatOptions.open) {
        chatOptions.open = false;
        chatOptions.querySelector("summary").focus();
    }
});

clearChatBtn.addEventListener("click", () => {
    chatOptions.open = false;
    const contact = selectedUser;
    if (!contact || !window.confirm("Clear this chat for you? The other person will keep their messages.")) return;

    if (!socket.connected) {
        window.alert("Not connected. Try again when the connection returns.");
        return;
    }

    clearChatBtn.disabled = true;
    socket.timeout(8000).emit("clearPrivateChat", { receiver: contact }, (error, result) => {
        clearChatBtn.disabled = false;
        if (error || !result?.ok) {
            window.alert(result?.message || "Could not confirm the change. Reopen the chat to check.");
            return;
        }

        if (selectedUser === contact) {
            loadConversation("loadPrivateChat", { receiver: contact });
        }
    });
});

deleteContactBtn.addEventListener("click", () => {
    chatOptions.open = false;
    const contact = selectedUser;
    if (!contact || !window.confirm(`Delete ${contact} from your contacts? Messages are kept.`)) return;

    if (!socket.connected) {
        window.alert("Not connected. Try again when the connection returns.");
        return;
    }

    deleteContactBtn.disabled = true;
    socket.timeout(8000).emit("removeContact", contact, (error, result) => {
        deleteContactBtn.disabled = false;
        if (error || !result?.ok) {
            window.alert(result?.message || "Could not confirm the deletion. Refresh to check.");
            return;
        }

        removedContacts.add(contact);
        if (selectedUser === contact) closeRemovedContact();
        renderContacts();
    });
});

function closeRemovedContact() {
    selectedUser = null;

    // Ignore a history response if it arrives after the contact was removed.
    historyRequest++;
    historyPending = false;
    pendingMessages = [];
    messageInput.value = "";
    typingIndicator.textContent = "";
    cancelFileBtn.click();
    updateChatOptions();
    messages.replaceChildren();
    chatHeader.textContent = "Choose a conversation";
    updateHeaderPhoto();
    chatStatus.textContent = "Select a contact or group";
    showConversationNotice("Contact removed. Your chat history was kept.");
}

function showConversationNotice(text) {
    const notice = document.createElement("p");
    notice.className = "welcome-message";
    notice.textContent = text;
    messages.appendChild(notice);
}

function showIncoming(chatData) {
    if (historyPending) {
        pendingMessages.push(chatData);
        return;
    }
    messages.querySelector(".welcome-message")?.remove();
    displayMessage(chatData);
}

function loadConversation(event, payload) {
    const requestId = ++historyRequest;
    historyPending = true;
    pendingMessages = [];
    renderedIds = new Set();
    messages.replaceChildren();
    typingIndicator.textContent = "";
    cancelFileBtn.click();
    showConversationNotice("Loading messages…");
    socket.timeout(8000).emit(event, payload, (error, result) => {
        if (requestId !== historyRequest) return;
        historyPending = false;
        messages.replaceChildren();
        if (error || !result?.ok) {
            showConversationNotice(result?.message || "Couldn’t load messages. Reopen the conversation to retry.");
        } else {
            result.messages.forEach(displayMessage);
            if (event === "loadPrivateChat") {
                // Loading history also delivers any saved messages the browser hadn't received.
                const ids = result.messages
                    .filter(message => message.receiver === username && !message.deliveredAt)
                    .map(message => message._id);
                for (let i = 0; i < ids.length; i += 100) {
                    reportDirectReceipts(ids.slice(i, i + 100), "delivered");
                }
            }
        }
        pendingMessages.forEach(showIncoming);
        pendingMessages = [];
        if (!messages.childElementCount) showConversationNotice("No messages yet. Say hello!");
    });
}

// =========================
// SOCKET ERROR
// =========================

socket.on("connect_error", (error) => {


console.log(
    "Socket connection error:",
    error
);


});

// =========================
// EMOJI PICKER
// =========================

const emojiBtn = document.getElementById("emojiBtn");
const emojiPicker = document.getElementById("emojiPicker");

emojiBtn.addEventListener("click", () => {
    emojiPicker.hidden = !emojiPicker.hidden;
});

emojiPicker.addEventListener("click", (event) => {
    const button = event.target.closest("button");

    if (!button) return;

    const emoji = button.textContent;
    const start = messageInput.selectionStart;
    const end = messageInput.selectionEnd;
    const text = messageInput.value;

    messageInput.value =
        text.slice(0, start) +
        emoji +
        text.slice(end);

    messageInput.focus();

    const cursorPosition = start + emoji.length;

    messageInput.setSelectionRange(
        cursorPosition,
        cursorPosition
    );

    emojiPicker.hidden = true;
});

// Close picker when clicking outside
document.addEventListener("click", (event) => {
    if (
        !emojiPicker.contains(event.target) &&
        !emojiBtn.contains(event.target)
    ) {
        emojiPicker.hidden = true;
    }
});

// ===============================
// FILE SENDING FEATURE
// ===============================

const fileBtn = document.getElementById("fileBtn");
const fileInput = document.getElementById("fileInput");
const filePreview = document.getElementById("filePreview");
const fileNameDisplay = document.getElementById("fileName");
const cancelFileBtn = document.getElementById("cancelFileBtn");

let selectedFile = null;

// Open file selector
fileBtn.addEventListener("click", () => {

    if (!selectedUser) {
        alert("Please select a user first");
        return;
    }

    fileInput.click();
});

// Select file
fileInput.addEventListener("change", () => {

    selectedFile = fileInput.files[0];

    if (!selectedFile) return;

    if (selectedFile.size > 10 * 1024 * 1024) {
        alert("Maximum file size is 10 MB");

        selectedFile = null;
        fileInput.value = "";
        return;
    }

    fileNameDisplay.textContent =
        `${selectedFile.name} (${(selectedFile.size / 1024).toFixed(1)} KB)`;

    filePreview.hidden = false;
});

// Cancel selected file
cancelFileBtn.addEventListener("click", () => {

    selectedFile = null;
    fileInput.value = "";
    filePreview.hidden = true;

});

// Upload and send file
async function sendFile() {

    if (!selectedFile || !selectedUser || selectedGroup) return;

    const formData = new FormData();

    formData.append("file", selectedFile);
    formData.append("receiver", selectedUser);

    const sendButton = document.getElementById("fileBtn");

    try {

        sendButton.disabled = true;
        sendButton.textContent = "⏳";

        const response = await fetch("/api/upload", {

            method: "POST",

            headers: {
                Authorization: `Bearer ${token}`
            },

            body: formData

        });

        const result = await response.json();

        if (!response.ok) {
            throw new Error(result.message || "Upload failed");
        }

        selectedFile = null;
        fileInput.value = "";
        filePreview.hidden = true;

        console.log("File sent successfully:", result);

    } catch (error) {

        console.error("File sending error:", error);
        alert(error.message || "Unable to send file");

    } finally {

        sendButton.disabled = false;
        sendButton.textContent = "📎";

    }
}


// Use Enter to send selected file
fileInput.addEventListener("change", () => {
    // File is ready for sending
});
document.getElementById("sendFileBtn")
    .addEventListener("click", sendFile);

// ===============================
// CONTACT SEARCH + THEME HELPERS
// ===============================
const userSearchInput = document.getElementById("userSearch");
function filterContacts() {
    const query = userSearchInput.value.trim().toLowerCase();
    document.querySelectorAll("#userList .user-item").forEach(item => {
        item.hidden = !item.dataset.username.toLowerCase().includes(query);
    });
}
userSearchInput.addEventListener("input", filterContacts);
const contactCount = document.getElementById("contactCount");
if (contactCount) {
    const updateContactCount = () => {
        contactCount.textContent = document.querySelectorAll("#userList .user-item").length;
    };
    const contactObserver = new MutationObserver(updateContactCount);
    contactObserver.observe(userList, { childList: true });
    updateContactCount();
}

const groupList = document.getElementById("groupList");
const groupDialog = document.getElementById("groupDialog");
const groupForm = document.getElementById("groupForm");
const groupName = document.getElementById("groupName");
const groupMembers = document.getElementById("groupMembers");
const groupError = document.getElementById("groupError");
const createGroupBtn = document.getElementById("createGroupBtn");
let sendingGroupText = false;

// Build the same avatar and label for contact and group rows.
function addConversationLabel(button, title, subtitle, kind, user) {
    const avatar = document.createElement("span");
    avatar.className = `list-avatar list-avatar--${kind}`;
    paintAvatar(avatar, user || { username: title }, kind === "group");
    avatar.setAttribute("aria-hidden", "true");

    const label = document.createElement("span");
    label.className = "conversation-label";
    const name = document.createElement("strong");
    name.textContent = title;
    const meta = document.createElement("small");
    meta.className = `conversation-meta conversation-meta--${kind}`;
    meta.textContent = subtitle;
    label.append(name, meta);
    button.append(avatar, label);
}

function renderGroups() {
    groupList.replaceChildren();
    const ordered = [...groups.values()].sort((a, b) =>
        String(b.createdAt).localeCompare(String(a.createdAt)) || b._id.localeCompare(a._id));
    if (!ordered.length) {
        const empty = document.createElement("p");
        empty.className = "group-empty";
        empty.textContent = "No groups yet";
        groupList.appendChild(empty);
    }
    for (const group of ordered) {
        const item = document.createElement("button");
        item.type = "button";
        item.className = "user-item contact-option";
        item.classList.toggle("active", group._id === selectedGroup);
        const count = group.members.length;
        addConversationLabel(item, group.name, `${count} members`, "group");
        item.addEventListener("click", () => openGroup(group));
        groupList.appendChild(item);
    }
}

function openGroup(group) {
    if (selectedGroup !== group._id) messageInput.value = "";
    selectedGroup = group._id;
    selectedUser = null;
    updateChatOptions();
    fileBtn.hidden = true;
    chatHeader.textContent = group.name;
    updateHeaderPhoto();
    chatStatus.textContent = `${group.members.length} members · Text chat`;
    document.querySelectorAll("#userList .user-item").forEach(item => item.classList.remove("active"));
    document.querySelector(".sidebar").classList.remove("mobile-open");
    renderGroups();
    loadConversation("loadGroupChat", { groupId: selectedGroup });
}

function refreshGroups() {
    socket.timeout(8000).emit("listGroups", {}, (error, result) => {
        if (!error && result?.ok) {
            result.groups.forEach(group => groups.set(group._id, group));
            renderGroups();
        } else if (!groups.size) {
            groupList.textContent = "Couldn’t load groups.";
        }
    });
}

socket.on("groupCreated", group => {
    groups.set(group._id, group);
    renderGroups();
});

socket.on("groupMessage", chatData => {
    if (chatData.groupId === selectedGroup) showIncoming(chatData);
});

function sendGroupText(message) {
    if (!message || sendingGroupText) return;
    if (!socket.connected) {
        typingIndicator.textContent = "Not connected. Try again when the connection returns.";
        return;
    }
    if (message.length > 4000) {
        typingIndicator.textContent = "Messages can be at most 4,000 characters.";
        return;
    }
    const groupId = selectedGroup;
    const draft = messageInput.value;
    sendingGroupText = true;
    socket.timeout(8000).emit("groupChatMessage", { groupId, message }, (error, result) => {
        sendingGroupText = false;
        if (selectedGroup !== groupId) return;
        if (error || !result?.ok) {
            typingIndicator.textContent = result?.message || "Delivery wasn’t confirmed. Check the chat before retrying.";
            return;
        }
        if (messageInput.value === draft) messageInput.value = "";
        typingIndicator.textContent = "";
        showIncoming(result.message);
    });
}

document.getElementById("newGroupBtn").addEventListener("click", () => {
    groupForm.reset();
    groupError.textContent = "";
    groupMembers.replaceChildren();
    for (const contact of contacts) {
        const label = document.createElement("label");
        const box = document.createElement("input");
        box.type = "checkbox";
        box.name = "members";
        box.value = contact.username;
        label.append(box, document.createTextNode(contact.username));
        groupMembers.appendChild(label);
    }
    if (!contacts.length) groupMembers.textContent = "No contacts loaded yet.";
    createGroupBtn.disabled = !contacts.length;
    groupDialog.showModal();
    groupName.focus();
});

document.getElementById("cancelGroupBtn").addEventListener("click", () => groupDialog.close());

groupForm.addEventListener("submit", event => {
    event.preventDefault();
    const members = new FormData(groupForm).getAll("members");
    if (!members.length || members.length > 49) {
        groupError.textContent = "Choose between 1 and 49 contacts.";
        return;
    }
    if (!socket.connected) {
        groupError.textContent = "Not connected. Try again when the connection returns.";
        return;
    }
    createGroupBtn.disabled = true;
    groupError.textContent = "";
    socket.timeout(8000).emit("createGroup", { name: groupName.value, members }, (error, result) => {
        createGroupBtn.disabled = false;
        if (error || !result?.ok) {
            groupError.textContent = result?.message || "Creation wasn’t confirmed. Check your group list before retrying.";
            return;
        }
        groups.set(result.group._id, result.group);
        if (groupDialog.open) {
            groupDialog.close();
            openGroup(result.group);
        }
    });
});

function paintAvatar(element, user, useInitials = false) {
    const initials = user.username.trim().split(/\s+/).slice(0, 2)
        .map(word => Array.from(word)[0]?.toUpperCase() || "").join();
    // Show the default person icon until an uploaded photo loads.
    if (useInitials) {
        element.textContent = initials || "?";
    } else {
        const placeholder = new Image();
        placeholder.src = "/default-avatar.svg";
        placeholder.alt = "";
        element.replaceChildren(placeholder);
    }
    element.dataset.photoVersion = user.avatarVersion || "";
    if (!user.avatarVersion) return;

    // Request each photo version once, even when it appears in multiple places.
    let photo = photoCache.get(user.username);
    if (photo?.version !== user.avatarVersion) {
        photo?.url.then(url => { if (url) URL.revokeObjectURL(url); });
        photo = {
            version: user.avatarVersion,
            url: fetch(`/api/profile-photo/${encodeURIComponent(user.username)}`, {
                headers: { Authorization: `Bearer ${token}` }
            }).then(response => response.ok ? response.blob() : null)
                .then(blob => blob ? URL.createObjectURL(blob) : null)
                .catch(() => null)
        };
        photoCache.set(user.username, photo);
    }

    photo.url.then(url => {
        if (!url || element.dataset.photoVersion !== user.avatarVersion) return;
        const image = new Image();
        image.className = "avatar-photo";
        image.alt = "";
        image.onload = () => {
            if (element.dataset.photoVersion === user.avatarVersion) element.replaceChildren(image);
        };
        image.src = url;
    });
}

function updateHeaderPhoto() {
    const contact = contacts.find(user => user.username === selectedUser);
    if (contact) return paintAvatar(headerAvatar, contact);
    headerAvatar.dataset.photoVersion = "";
    headerAvatar.replaceChildren(defaultHeaderIcon.cloneNode(true));
}

function updatePhotoVersion({ username: name, avatarVersion }) {
    const user = allUsers.find(contact => contact.username === name);
    if (user) user.avatarVersion = avatarVersion;
    renderContacts();
}

socket.on("profilePhotoChanged", updatePhotoVersion);

const cropDialog = document.getElementById("photoCropDialog");
const cropCanvas = document.getElementById("photoCropPreview");
const cropZoom = document.getElementById("photoCropZoom");
const cropError = document.getElementById("photoCropError");
const saveCrop = document.getElementById("savePhotoCrop");
const cancelCrop = document.getElementById("cancelPhotoCrop");
let cropImage, drag;
let cropX = 0.5, cropY = 0.5;

function cropSize() {
    return Math.min(cropImage.naturalWidth, cropImage.naturalHeight) / Number(cropZoom.value);
}

// Keep the crop inside the photo. The canvas is both the preview and the saved image.
function drawPhotoCrop() {
    const size = cropSize();
    const context = cropCanvas.getContext("2d");
    context.fillStyle = "#fff";
    context.fillRect(0, 0, cropCanvas.width, cropCanvas.height);
    context.drawImage(cropImage, cropX * (cropImage.naturalWidth - size),
        cropY * (cropImage.naturalHeight - size), size, size,
        0, 0, cropCanvas.width, cropCanvas.height);
}

function movePhotoCrop(dx, dy) {
    const size = cropSize();
    const scale = size / cropCanvas.clientWidth;
    const clamp = value => Math.max(0, Math.min(1, value));
    cropX = clamp(cropX - dx * scale / Math.max(1, cropImage.naturalWidth - size));
    cropY = clamp(cropY - dy * scale / Math.max(1, cropImage.naturalHeight - size));
    drawPhotoCrop();
}

ownAvatar.addEventListener("click", () => photoInput.click());
photoInput.addEventListener("change", async () => {
    const [photo] = photoInput.files;
    photoInput.value = "";
    if (!photo) return;
    if (photo.size > 15 * 1024 * 1024) {
        window.alert("Choose a photo smaller than 15 MB.");
        return;
    }

    ownAvatar.disabled = true;
    const url = URL.createObjectURL(photo);
    try {
        const image = new Image();
        image.src = url;
        await image.decode();
        cropImage = image;
        cropX = cropY = 0.5;
        cropZoom.value = "1";
        cropError.textContent = "";
        drawPhotoCrop();
        cropDialog.showModal();
    } catch {
        window.alert("Choose a valid JPEG, PNG, or WebP photo.");
    } finally {
        URL.revokeObjectURL(url);
        ownAvatar.disabled = false;
    }
});

cropZoom.addEventListener("input", drawPhotoCrop);
cropCanvas.addEventListener("pointerdown", event => {
    if (!event.isPrimary || event.button !== 0) return;
    cropCanvas.setPointerCapture(event.pointerId);
    drag = event;
});
cropCanvas.addEventListener("pointermove", event => {
    if (!drag || event.pointerId !== drag.pointerId) return;
    movePhotoCrop(event.clientX - drag.clientX, event.clientY - drag.clientY);
    drag = event;
});
cropCanvas.addEventListener("lostpointercapture", () => { drag = null; });
cropCanvas.addEventListener("keydown", event => {
    const directions = { ArrowLeft: [-8, 0], ArrowRight: [8, 0], ArrowUp: [0, -8], ArrowDown: [0, 8] };
    if (!directions[event.key]) return;
    event.preventDefault();
    movePhotoCrop(...directions[event.key]);
});
cancelCrop.addEventListener("click", () => cropDialog.close());
cropDialog.addEventListener("cancel", event => {
    if (saveCrop.disabled) event.preventDefault();
});
cropDialog.addEventListener("close", () => {
    cropImage = drag = null;
    ownAvatar.focus();
});
document.getElementById("photoCropForm").addEventListener("submit", async event => {
    event.preventDefault();
    if (saveCrop.disabled || !cropImage) return;
    saveCrop.disabled = cancelCrop.disabled = true;
    cropError.textContent = "";
    try {
        const cropped = await new Promise(resolve => cropCanvas.toBlob(resolve, "image/jpeg", 0.9));
        if (!cropped) throw new Error("Could not crop your photo.");
        const form = new FormData();
        form.append("photo", cropped, "profile.jpg");
        const response = await fetch("/api/profile-photo", {
            method: "POST",
            headers: { Authorization: 'Bearer ' + token },
            body: form
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result.message || "Could not save your photo.");
        updatePhotoVersion(result);
        cropDialog.close();
    } catch (error) {
        cropError.textContent = error.message || "Could not save your photo.";
    } finally {
        saveCrop.disabled = cancelCrop.disabled = false;
    }
});

paintAvatar(ownAvatar, { username: username || "User" });
loadContacts();
