require("dotenv").config();
const bcrypt = require("bcrypt");
const jwt = require("jsonwebtoken");
const path = require('path');
const express = require("express");
const http = require("http"); 
const { Server } = require("socket.io");
const mongoose = require("mongoose");

const Message = require("./models/Message");
const User = require("./models/User");
const Group = require("./models/Group");
const GroupMessage = require("./models/GroupMessage");
const { installGroupChat, userRoom } = require("./group-chat");
const { installDirectReceipts } = require("./direct-receipts");
const { installDirectHistory } = require("./direct-history");
const { installProfilePhotos } = require("./profile-photo");

const app = express();
const server = http.createServer(app);
const io = new Server(server);
const JWT_SECRET = process.env.JWT_SECRET;
const multer =require("multer");
const fs= require ("fs");
const crypto=require("crypto");

app.use(express.static("public"));


// ===============================
// MongoDB Connection
// ===============================

mongoose.connect(process.env.MONGODB_URI)
    .then(() => {
        console.log("MongoDB connected");
    })
    .catch((error) => {
        console.log("MongoDB connection error:", error);
    });


// ===============================
// Socket.IO
// ===============================

io.use((socket, next) => {
    const token = socket.handshake.auth.token;

    if (!token) {
        return next(new Error("Authentication required"));
    }

    try {
        const decoded = jwt.verify(token, JWT_SECRET);

        socket.user = decoded;

        next();
    } catch (error) {
        next(new Error("Invalid or expired token"));
    }
});

io.on("connection", (socket) => {
    console.log("User connected:", socket.id);
    console.log("Authenticated user:", socket.user.username);
    installGroupChat(io, socket, { Group, GroupMessage, User });
    installDirectReceipts(io, socket, Message);

    // =========================
    // JOIN CHAT
    // =========================

    socket.on("joinChat", async () => {

        try {
        const username = socket.user.username;

        
const user = await User.findOne({  username });

if (!user) {
    console.log("User not found in database:", username);
    return;
}
 

user.socketId = socket.id;
user.online = true;

await user.save();

console.log("User online:", username);

io.emit("userStatus", {
    username: username,
    online: true
});

 const users = await User.find()
    .select("fullName username online avatarVersion")
    .lean();

console.log("Users found:", users.length);


socket.emit("userList", users);


socket.broadcast.emit("userList", users);

        } catch (error) {

            console.log(
                "User registration error:",
                error
            );

        }

    });


    // Save the removal on the requester, not on the contact being removed.
    socket.on("removeContact", async (contact, reply) => {
        if (typeof reply !== "function") return;

        const username = socket.user.username;
        if (typeof contact !== "string" || !contact.trim() || contact === username) {
            return reply({ ok: false, message: "Choose a valid contact." });
        }

        try {
            if (!(await User.exists({ username: contact }))) {
                return reply({ ok: false, message: "That contact no longer exists." });
            }

            // $addToSet avoids duplicates if the user retries the request.
            const result = await User.updateOne(
                { username },
                { $addToSet: { removedContacts: contact } }
            );

            if (!result.matchedCount) {
                return reply({ ok: false, message: "Sign in again and retry." });
            }

            reply({ ok: true });
        } catch (error) {
            console.error("Remove contact failed:", error.message);
            reply({ ok: false, message: "Could not delete the contact. Try again." });
        }
    });

    // =========================
    // PRIVATE MESSAGE
    // =========================

    socket.on("chatMessage", async data => {
        const username = socket.user.username;
        const receiver = data?.receiver;
        const message = typeof data?.message === "string" ? data.message.trim() : "";
        if (!message || typeof receiver !== "string" || !receiver.trim()) return;

        try {
            if (!(await User.exists({ username: receiver }))) return;
            const saved = await Message.create({ username, receiver, message });
            // The saved message gives the sender a single tick, even when the recipient is offline.
            io.to([userRoom(username), userRoom(receiver)]).emit("privateMessage", saved);
        } catch (error) {
            console.error("Could not save private message:", error.message);
        }
    });

    // =========================
    // LOAD PRIVATE CHAT HISTORY
    // =========================

    installDirectHistory(socket, { User, Message });

    // =========================
    // TYPING INDICATOR
    // =========================

    socket.on("typing", async (data) => {

        try {

            const receiverUser =
                await User.findOne({
                    username: data.receiver
                });

            if (
                receiverUser &&
                receiverUser.socketId
            ) {

                io.to(
                    receiverUser.socketId
                ).emit(
                    "typing",
                    data
                );

            }

        } catch (error) {

            console.log(
                "Typing error:",
                error
            );

        }

    });


    // =========================
    // USER DISCONNECT
    // =========================

    socket.on(
        "disconnect",
        async () => {

            console.log(
                "User disconnected:",
                socket.id
            );

            try {

                const user =
                    await User.findOne({
                        socketId:
                            socket.id
                    });

                if (user) {

                    const username =
                        user.username;

                    user.online = false;
                    user.socketId = null;

                    await user.save();


                    io.emit(
                        "userStatus",
                        {
                            username:
                                username,

                            online: false
                        }
                    );


                    const users =
                        await User.find().select("fullName username online avatarVersion").lean();

                    io.emit(
                        "userList",
                        users
                    );

                }

            } catch (error) {

                console.log(
                    "Disconnect update error:",
                    error
                );

            }

        }
    );

});
app.use(express.json());
installProfilePhotos(app, io, User, authenticateToken);

// Login loads contacts over HTTP, without waiting for a socket presence update.
app.get("/api/contacts", authenticateToken, async (req, res) => {
    try {
        const user = await User.findOne({ username: req.user.username })
            .select("removedContacts")
            .lean();

        if (!user) return res.status(401).json({ message: "Please sign in again." });

        const users = await User.find().select("username online avatarVersion").lean();
        return res.json({ users, removedContacts: user.removedContacts || [] });
    } catch (error) {
        console.error("Load contacts failed:", error.message);
        return res.status(503).json({ message: "Could not load contacts. Try again." });
    }
});


// =========================
// REGISTER USER
// =========================

app.post("/api/register", async (req, res) => {

    try {

        const { fullName, username, password } = req.body;

        if (!fullName || !username || !password) {

            return res.status(400).json({
                message: "Username and password are required"
            });

        }

        const existingUser =
            await User.findOne({ username });

        if (existingUser) {

            return res.status(400).json({
                message: "Username already exists"
            });

        }

        const hashedPassword =
            await bcrypt.hash(password, 10);

        const user =
            new User({
                fullName: fullName.trim(),
                username: username.trim(),

                password: hashedPassword,

                online: false

            });

        await user.save();

        res.status(201).json({
            message: "Registration successful"
        });

    } catch (error) {

        console.log(
            "Registration error:",
            error
        );

        res.status(500).json({
            message: "Server error"
        });

    }

});
app.post("/api/login", async (req, res) => {

    try {

        const { username, password } = req.body;

        if (!username || !password) {

            return res.status(400).json({
                message: "Username and password are required"
            });

        }

        const user =
            await User.findOne({ username });

        if (!user) {

            return res.status(401).json({
                message: "Invalid username or password"
            });

        }

        const passwordMatch =
            await bcrypt.compare(
                password,
                user.password
            );

        if (!passwordMatch) {

            return res.status(401).json({
                message: "Invalid username or password"
            });

        }

        const token =
            jwt.sign(
                {
                    userId: user._id,
                    username: user.username
                },
                JWT_SECRET,
                {
                    expiresIn: "1d"
                }
            );

        res.json({

            message: "Login successful",

            token: token,

            username: user.username

        });

    } catch (error) {

        console.log(
            "Login error:",
            error
        );

        res.status(500).json({
            message: "Server error"
        });

    }

});

// file upload configuration

// Use temporary storage on Vercel and keep uploads local on your PC.
const uploadDir = path.join(
    process.env.VERCEL === '1' ? require('node:os').tmpdir() : __dirname,
    'uploads'
);

if(!fs.existsSync(uploadDir)){
    fs.mkdirSync(uploadDir,{ recursive: true});

}
const storage =multer.diskStorage({
    destination:(req,file,cb)=>{
        cb(null,uploadDir);
    },
    filename:(req,file,cb)=>{
        const extension=path.extname(file.originalname).toLowerCase();
        cb(null,crypto.randomUUID()+ extension);
    }
});
const allowedExtensions=[
    ".jpg",".jpeg",".png",".webp",
    ".pdf",".doc",".docx",
    ".txt",".csv",".xlsx",".pptx",".zip"
];

const upload =multer(
{
    storage:storage,

    limits:{
        fileSize:10*1024*1024
    },
fileFilter:(req,file,cb)=>{
    const extension=path.extname(file.originalname).toLowerCase();
    if (!allowedExtensions.includes(extension)){
        return cb (new Error ("File type not found"));

    }
    cb(null,true);
}
}
);



// ===============================
// SEND FILE API
// ===============================

app.post(
    "/api/upload",
    authenticateToken,
    upload.single("file"),
    async (req, res) => {

        let uploadedPath;

        try {
            if (!req.file) {
                return res.status(400).json({
                    message: "Please select a file"
                });
            }

            uploadedPath = req.file.path;

            const senderUsername = req.user.username;
            const receiverUsername = req.body.receiver;

            if (!receiverUsername) {
                fs.unlinkSync(uploadedPath);

                return res.status(400).json({
                    message: "Receiver is required"
                });
            }

            const receiverUser = await User.findOne({
                username: receiverUsername
            });

            if (!receiverUser) {
                fs.unlinkSync(uploadedPath);

                return res.status(404).json({
                    message: "Receiver not found"
                });
            }

            const newMessage = new Message({
                username: senderUsername,
                receiver: receiverUsername,

                message: "",

                attachment: {
                    url: req.file.filename,
                    originalName: req.file.originalname,
                    mimeType: req.file.mimetype,
                    size: req.file.size
                }
            });

            await newMessage.save();

            io.to([userRoom(senderUsername), userRoom(receiverUsername)])
                .emit("privateMessage", newMessage);

            res.status(201).json({
                message: "File sent successfully",
                data: newMessage
            });

        } catch (error) {

            if (uploadedPath && fs.existsSync(uploadedPath)) {
                fs.unlinkSync(uploadedPath);
            }

            console.log("File upload error:", error);

            res.status(500).json({
                message: "File upload failed"
            });
        }
    }
);




// ===============================
// DOWNLOAD FILE API
// ===============================

app.get(
    "/api/files/:messageId",
    authenticateToken,
    async (req, res) => {

        try {
            const message = await Message.findById(
                req.params.messageId
            );

            if (!message || !message.attachment ||
                !message.attachment.url) {

                return res.status(404).json({
                    message: "File not found"
                });
            }

            const username = req.user.username;

            // Only sender and receiver can download
            if (
                message.username !== username &&
                message.receiver !== username
            ) {
                return res.status(403).json({
                    message: "Access denied"
                });
            }

            const filename = path.basename(
                message.attachment.url
            );

            const filePath = path.join(
                uploadDir,
                filename
            );

            if (!fs.existsSync(filePath)) {
                return res.status(404).json({
                    message: "File missing from storage"
                });
            }

            res.download(
                filePath,
                message.attachment.originalName
            );

        } catch (error) {

            console.log("Download error:", error);

            res.status(500).json({
                message: "Download failed"
            });
        }
    }
);


// STATIC FILES & HTML ROUTES (PASTE HERE)
// ==========================================
app.use(express.static(path.join(__dirname, 'public')));

app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.get('/login', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'login.html'));
});

app.get('/register', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'register.html'));
})



// jwt authentication for https requests
function authenticateToken(req, res, next) {

    const authHeader = req.headers.authorization;

    if (!authHeader || !authHeader.startsWith("Bearer ")) {
        return res.status(401).json({
            message: "Authentication required"
        });
    }

    const token = authHeader.split(" ")[1];
    try {
        req.user = jwt.verify(token, JWT_SECRET);
        next();
    } catch (error) {
        return res.status(401).json({
            message: "Invalid or expired token"
        });
    }
}


app.use((error, req, res, next) => {

    if (error instanceof multer.MulterError) {
        return res.status(400).json({
            message: error.code === "LIMIT_FILE_SIZE"
                ? "Maximum file size is 10 MB"
                : error.message
        });
    }

    if (error) {
        return res.status(400).json({
            message: error.message
        });
    }

    next();
});


// ===============================
// Start Server
// ===============================

server.listen(3000, () => {

    console.log(
        "Server running on http://localhost:3000"
    );

});


app.get('/favicon.ico', (req, res) => res.status(204).end());
app.use(express.json());
