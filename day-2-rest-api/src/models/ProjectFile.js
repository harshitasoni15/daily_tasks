const mongoose = require('mongoose');

const projectFileSchema = new mongoose.Schema(
  {
    project: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Project',
      required: true
    },
    ownerId: {
      type: String,
      required: true,
      trim: true,
      maxlength: 100
    },
    originalName: {
      type: String,
      required: true,
      maxlength: 255
    },
    storageName: {
      type: String,
      required: true,
      match: /^[0-9a-f-]{36}\.(jpg|png|webp|pdf)$/
    },
    mimeType: {
      type: String,
      required: true,
      enum: ['image/jpeg', 'image/png', 'image/webp', 'application/pdf']
    },
    size: {
      type: Number,
      required: true,
      min: 1,
      max: 5 * 1024 * 1024
    }
  },
  { timestamps: true }
);

projectFileSchema.index({ project: 1, createdAt: -1 });

module.exports = mongoose.model('ProjectFile', projectFileSchema);
