const { userRoom } = require("./group-chat");

const BATCH_SIZE = 100;
const isMessageId = id => typeof id === "string" && /^[a-f0-9]{24}$/i.test(id);

function installDirectReceipts(io, socket, Message) {
    const receiver = socket.user.username;

    // Replay only unconfirmed direct messages when the recipient comes back online.
    socket.on("pendingDirectMessages", async reply => {
        if (typeof reply !== "function") return;
        try {
            const messages = await Message.find({ receiver, deliveredAt: null })
                .sort({ createdAt: 1, _id: 1 }).limit(BATCH_SIZE).lean();
            reply({ ok: true, messages });
        } catch (error) {
            console.error("Pending message lookup failed:", error.message);
            reply({ ok: false });
        }
    });

    socket.on("directReceipt", async (data, reply) => {
        if (typeof reply !== "function") return;
        const { ids, state } = data || {};
        if (!Array.isArray(ids) || !ids.length || ids.length > BATCH_SIZE ||
            !ids.every(isMessageId) || !["delivered", "read"].includes(state)) {
            return reply({ ok: false });
        }

        try {
            // Match the authenticated recipient, not an identity supplied by the browser.
            const filter = { _id: { $in: ids }, receiver };
            const now = new Date();
            await Message.updateMany({ ...filter, deliveredAt: null }, { $set: { deliveredAt: now } });
            if (state === "read") {
                await Message.updateMany({ ...filter, readAt: null }, { $set: { readAt: now } });
            }

            // Keep the original timestamps; duplicate or late acknowledgements never downgrade a tick.
            const messages = await Message.find(filter).select("username deliveredAt readAt").lean();
            for (const message of messages) {
                io.to(userRoom(message.username)).emit("directReceiptUpdated", {
                    id: String(message._id),
                    state: message.readAt ? "read" : "delivered"
                });
            }
            reply({ ok: true });
        } catch (error) {
            console.error("Couldn't save a direct message receipt:", error.message);
            reply({ ok: false });
        }
    });
}

module.exports = { installDirectReceipts };
