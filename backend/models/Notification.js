const mongoose = require('mongoose');

const eventTypes = Object.freeze({
    REQUESTED: 'SESSION_REQUESTED',
    ACCEPTED: 'SESSION_ACCEPTED',
    REJECTED: 'SESSION_REJECTED',
    COMPLETED: 'SESSION_COMPLETED',
    RESCHEDULED: 'SESSION_RESCHEDULED',
    CANCELLED: 'SESSION_CANCELLED',
    REMINDER: 'SESSION_REMINDER',
    MESSAGE: 'NEW_MESSAGE'
});

const schema = new mongoose.Schema({
    recipient: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    sessionRequest: { type: mongoose.Schema.Types.ObjectId, ref: 'SessionRequest', required: true },
    type: { type: String, enum: Object.values(eventTypes), required: true },
    title: { type: String, required: true, trim: true },
    message: { type: String, required: true, trim: true },
    requestVersion: { type: Number, required: true, min: 0, validate: Number.isSafeInteger },
    eventKey: { type: String, required: true },
    readAt: { type: Date, default: null },
    createdAt: { type: Date, required: true, default: Date.now, immutable: true }
}, { versionKey: false });

schema.index({ eventKey: 1 }, { unique: true });
schema.index({ recipient: 1, createdAt: -1, _id: -1 });
schema.index({ recipient: 1, readAt: 1 });

const Notification = mongoose.model('Notification', schema);
module.exports = { Notification, eventTypes };
