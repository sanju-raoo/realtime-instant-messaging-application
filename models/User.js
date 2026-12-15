const mongoose = require("mongoose");

const userSchema = new mongoose.Schema({
     fullName: {
    type: String,
    required: true,
    trim: true
},
    username: {
        type: String,
        required: true,
        unique: true
    },

    password: {
        type: String,
        required: true
    },

    // Removing a contact only hides them for this account.
    removedContacts: {
        type: [String],
        default: []
    },

    // Last time this account cleared each one-to-one conversation.
    clearedChats: { type: Map, of: Date, default: {} },

    // Keep image bytes out of regular contact and presence responses.
    avatarVersion: { type: String, default: null },
    profilePhoto: {
        type: new mongoose.Schema({
            data: Buffer,
            type: String
        }, { _id: false }),
        select: false
    },

    socketId: {
        type: String,
        default: null
    },

    online: {
        type: Boolean,
        default: false
    }

});

const User = mongoose.model("User", userSchema);

module.exports = User;