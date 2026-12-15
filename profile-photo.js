const multer = require("multer");
const { randomUUID } = require("node:crypto");

const MAX_PHOTO_SIZE = 1024 * 1024;
const uploadPhoto = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: MAX_PHOTO_SIZE, files: 1, fields: 0 }
}).single("photo");

// Read the actual file signature instead of trusting the filename or upload type.
function imageType(bytes) {
    if (bytes.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return "image/jpeg";
    if (bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return "image/png";
    if (bytes.toString("ascii", 0, 4) === "RIFF" &&
        bytes.toString("ascii", 8, 12) === "WEBP") return "image/webp";
    return null;
}

function installProfilePhotos(app, io, User, authenticate) {
    app.post("/api/profile-photo", authenticate, (req, res, next) => {
        uploadPhoto(req, res, error => {
            if (error?.code === "LIMIT_FILE_SIZE") {
                return res.status(413).json({ message: "Choose a photo smaller than 1 MB." });
            }
            if (error) return res.status(400).json({ message: "Choose one photo." });
            next();
        });
    }, async (req, res) => {
        const data = req.file?.buffer;
        const type = data && imageType(data);
        if (!type) return res.status(415).json({ message: "Choose a JPG, PNG, or WebP image." });

        // Only the account in the verified token can change its own photo.
        const username = req.user.username;
        const avatarVersion = randomUUID();
        const result = await User.updateOne(
            { username },
            { $set: { profilePhoto: { data, type }, avatarVersion } }
        );
        if (!result.matchedCount) return res.status(404).json({ message: "Account not found." });

        const avatar = { username, avatarVersion };
        io.emit("profilePhotoChanged", avatar);
        res.json(avatar);
    });

    app.get("/api/profile-photo/:username", authenticate, async (req, res) => {
        const user = await User.findOne({ username: req.params.username }).select("username +profilePhoto");
        const photo = user?.profilePhoto;
        if (!photo?.data) return res.sendStatus(404);

        res.set({
            "Content-Type": photo.type,
            "X-Content-Type-Options": "nosniff",
            "Cache-Control": "private, no-store"
        }).send(Buffer.from(photo.data));
    });
}

module.exports = { installProfilePhotos };
