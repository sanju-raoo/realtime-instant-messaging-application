const mongoose = require("mongoose");

const schema = new mongoose.Schema({
    groupId: { type: mongoose.Schema.Types.ObjectId, ref: "Group", required: true },
    username: { type: String, required: true },
    message: { type: String, required: true, maxlength: 4000 }
}, { timestamps: { createdAt: true, updatedAt: false } });

schema.index({ groupId: 1, createdAt: -1, _id: -1 });
module.exports = mongoose.model("GroupMessage", schema);
