const mongoose = require("mongoose");

const schema = new mongoose.Schema({
    name: { type: String, required: true, trim: true, maxlength: 60 },
    createdBy: { type: String, required: true },
    members: { type: [String], required: true, index: true }
}, { timestamps: true });

module.exports = mongoose.model("Group", schema);
