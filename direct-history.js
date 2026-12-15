const { createHash } = require("node:crypto");

// A fixed key lets MongoDB store a cutoff even if the contact name has punctuation.
function contactKey(contact) {
    return createHash("sha256").update(contact).digest("hex");
}

function installDirectHistory(socket, { User, Message }) {
    const username = socket.user.username;

    function handle(event, action) {
        socket.on(event, async (data, reply) => {
            if (typeof reply !== "function") return;
            const receiver = data?.receiver;
            if (typeof receiver !== "string" || !receiver.trim() || receiver === username) {
                return reply({ ok: false, message: "Select a contact." });
            }

            try {
                reply(await action(receiver));
            } catch (error) {
                console.error(`${event} failed:`, error.message);
                reply({ ok: false, message: "Could not update this conversation. Try again." });
            }
        });
    }

    handle("loadPrivateChat", async receiver => {
        const owner = await User.findOne({ username }).select("clearedChats").lean();
        if (!owner) return { ok: false, message: "Please sign in again." };

        const filter = {
            $or: [{ username, receiver }, { username: receiver, receiver: username }]
        };
        const clearedAt = owner.clearedChats?.[contactKey(receiver)];
        if (clearedAt) filter.createdAt = { $gt: clearedAt };

        const messages = await Message.find(filter).sort({ createdAt: 1, _id: 1 });
        return { ok: true, messages };
    });

    handle("clearPrivateChat", async receiver => {
        if (!(await User.exists({ username: receiver }))) {
            return { ok: false, message: "That contact no longer exists." };
        }

        // Only save a cutoff for the requester; nobody's message records are deleted.
        const result = await User.updateOne(
            { username },
            { $max: { [`clearedChats.${contactKey(receiver)}`]: new Date() } }
        );
        return result.matchedCount
            ? { ok: true }
            : { ok: false, message: "Please sign in again." };
    });
}

module.exports = { installDirectHistory };
