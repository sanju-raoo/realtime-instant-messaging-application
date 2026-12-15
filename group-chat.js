const userRoom = username => `group-chat:user:${username}`;
const validId = id => typeof id === "string" && /^[0-9a-f]{24}$/i.test(id);
const fail = message => ({ ok: false, message });
const ok = data => ({ ok: true, ...data });

function installGroupChat(io, socket, { Group, GroupMessage, User }) {
    const username = socket.user.username;
    const roomReady = Promise.resolve(socket.join(userRoom(username)));
    function handle(event, action) {
        socket.on(event, async (data, ack) => {
            if (typeof ack !== "function") return;
            let result;
            try {
                await roomReady;
                result = await action(data);
            } catch (error) {
                console.error(`${event} failed:`, error.message);
                result = fail("Something went wrong. Please try again.");
            }
            ack(result);
        });
    }

    handle("listGroups", async () => ok({
        groups: await Group.find({ members: username }).sort({ createdAt: -1, _id: -1 }).lean()
    }));

    handle("createGroup", async data => {
        const name = typeof data?.name === "string" ? data.name.trim() : "";
        const requested = data?.members;
        if (!name || name.length > 60) return fail("Enter a group name of 1–60 characters.");
        if (!Array.isArray(requested) || requested.length > 49 ||
            requested.some(member => typeof member !== "string" || !member.trim())) {
            return fail("Choose up to 49 contacts.");
        }
        const contacts = [...new Set(requested)].filter(member => member !== username);
        if (!contacts.length) return fail("Choose at least one contact.");
        const found = await User.find({ username: { $in: contacts } }).select("username").lean();
        if (found.length !== contacts.length) return fail("A selected contact no longer exists.");
        const group = await Group.create({ name, createdBy: username, members: [username, ...contacts] });
        io.to(group.members.map(userRoom)).emit("groupCreated", group);
        return ok({ group });
    });

    function findMembership(id) {
        if (!validId(id)) return null;
        return Group.findOne({ _id: id, members: username }).lean();
    }

    handle("loadGroupChat", async data => {
        const group = await findMembership(data?.groupId);
        if (!group) return fail("Group unavailable or you are not a member.");
        const messages = await GroupMessage.find({ groupId: group._id })
            .sort({ createdAt: -1, _id: -1 }).limit(100).lean();
        return ok({ messages: messages.reverse() });
    });

    handle("groupChatMessage", async data => {
        const message = typeof data?.message === "string" ? data.message.trim() : "";
        if (!message || message.length > 4000) return fail("Enter a message of 1–4000 characters.");
        const group = await findMembership(data?.groupId);
        if (!group) return fail("Group unavailable or you are not a member.");
        const saved = await GroupMessage.create({ groupId: group._id, username, message });
        io.to(group.members.map(userRoom)).emit("groupMessage", saved);
        return ok({ message: saved });
    });
}

module.exports = { installGroupChat, userRoom };
