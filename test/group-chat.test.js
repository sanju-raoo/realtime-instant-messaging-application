const test = require("node:test");
const assert = require("node:assert/strict");
const { installGroupChat } = require("../group-chat");

function fixture() {
    const users = ["alice", "bob", "carol", "outsider"];
    const groups = [];
    const messages = [];
    const emitted = [];
    const io = {
        to: rooms => ({ emit: (event, data) => emitted.push({ rooms, event, data }) })
    };
    const query = initial => {
        let value = initial;
        return {
            sort: () => query([...value].reverse()),
            limit(n) { value = value.slice(0, n); return this; },
            select() { return this; },
            lean: async () => value
        };
    };
    const idFor = index => String(index).padStart(24, "0");
    const stores = {
        User: { find: ({ username }) => query(users.filter(name => username.$in.includes(name))) },
        Group: {
            find: ({ members }) => query(groups.filter(group => group.members.includes(members))),
            findOne: ({ _id, members }) => query(groups.find(g => g._id === _id && g.members.includes(members))),
            async create(data) {
                const group = { ...data, _id: idFor(groups.length + 1) };
                groups.push(group);
                return group;
            }
        },
        GroupMessage: {
            find: ({ groupId }) => query(messages.filter(message => message.groupId === groupId)),
            async create(data) {
                const message = { ...data, _id: idFor(messages.length + 1) };
                messages.push(message);
                return message;
            }
        }
    };
    function user(username) {
        const handlers = {};
        installGroupChat(io, { user: { username }, join() {}, on: (event, fn) => handlers[event] = fn }, stores);
        return (event, data) => new Promise(resolve => handlers[event](data, resolve));
    }
    return { alice: user("alice"), bob: user("bob"), outsider: user("outsider"), emitted, messages };
}

test("members receive saved group text and can read history; outsiders cannot", async () => {
    const { alice, bob, outsider, messages, emitted } = fixture();
    const { group } = await alice("createGroup", { name: " Team ", members: ["bob", "bob", "alice", "carol"] });
    assert.equal(group.name, "Team");
    assert.deepEqual(group.members, ["alice", "bob", "carol"]);
    assert.equal((await bob("listGroups", {})).groups.length, 1);
    assert.deepEqual((await outsider("listGroups", {})).groups, []);
    assert.equal((await outsider("loadGroupChat", { groupId: group._id, username: "alice" })).ok, false);
    assert.equal((await outsider("groupChatMessage", { groupId: group._id, message: "hello", username: "alice" })).ok, false);
    assert.equal(messages.length, 0);
    const { message } = await bob("groupChatMessage", { groupId: group._id, message: " Hello! ", username: "alice" });
    assert.equal(message.username, "bob");
    assert.equal(message.message, "Hello!");
    assert.ok((await alice("groupChatMessage", { groupId: group._id, message: "Second" })).ok);
    assert.deepEqual((await alice("loadGroupChat", { groupId: group._id })).messages.map(m => m.message), ["Hello!", "Second"]);
    for (const event of emitted) {
        assert.deepEqual(event.rooms, ["group-chat:user:alice", "group-chat:user:bob", "group-chat:user:carol"]);
    }
});

test("rejects invalid group membership, names, IDs and message text", async () => {
    const { alice, messages } = fixture();
    for (const data of [
        null, { name: "  ", members: ["bob"] }, { name: "x".repeat(61), members: ["bob"] },
        { name: "Team", members: [{ $ne: null }] }, { name: "Team", members: ["unknown"] },
        { name: "Team", members: ["alice"] }, { name: "Team", members: Array(50).fill("bob") }
    ]) assert.equal((await alice("createGroup", data)).ok, false);
    const { group } = await alice("createGroup", { name: "Team", members: ["bob"] });
    for (const data of [
        { groupId: group._id, message: "   " }, { groupId: group._id, message: "x".repeat(4001) },
        { groupId: { $ne: null }, message: "hello" }, { groupId: "nonsense", message: "hello" }
    ]) assert.equal((await alice("groupChatMessage", data)).ok, false);
    assert.equal(messages.length, 0);
});
