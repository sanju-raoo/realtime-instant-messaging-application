
const mongoose = require("mongoose");

const messageSchema = new mongoose.Schema({
    username: {
        type: String,
        required: true,
        index: true
    },

    receiver: {
        type: String,
        required: true,
        index: true
    },

    message: {
        type: String,
        default: ""
    },

    // Image or file attachment
    attachment: {
        url: {
            type: String,
            default: null
        },
        originalName: {
            type: String,
            default: null
        },
        mimeType: {
            type: String,
            default: null
        },
        size: {
            type: Number,
            default: null
        }
    },

    // Reply to another message
    replyTo: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "Message",
        default: null
    },

    // Edit tracking
    edited: {
        type: Boolean,
        default: false
    },

    editedAt: {
        type: Date,
        default: null
    },

    // Soft deletion preserves chat history
    deleted: {
        type: Boolean,
        default: false
    },

    // Only the recipient's acknowledgement advances these two timestamps.
    deliveredAt: { type: Date, default: null },
    readAt: { type: Date, default: null },

    createdAt: {
        type: Date,
        default: Date.now
    }
});

messageSchema.index({ receiver: 1, deliveredAt: 1, createdAt: 1, _id: 1 });

const Message = mongoose.model("Message", messageSchema);

module.exports = Message;