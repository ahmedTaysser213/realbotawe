const { Client, GatewayIntentBits, Partials, REST, Routes, SlashCommandBuilder, Events, AuditLogEvent } = require("discord.js");
const sqlite3 = require("sqlite3").verbose();
require("dotenv").config();

const client = new Client({
    intents: [
        GatewayIntentBits.Guilds,
        GatewayIntentBits.GuildMembers,
        GatewayIntentBits.GuildModeration,
        GatewayIntentBits.GuildMessages
    ],
    partials: [Partials.Channel]
});

const db = new sqlite3.Database("./stats.db");

db.run(`
CREATE TABLE IF NOT EXISTS stats (
    userId TEXT PRIMARY KEY,
    tickets INTEGER DEFAULT 0,
    bans INTEGER DEFAULT 0,
    kicks INTEGER DEFAULT 0,
    timeouts INTEGER DEFAULT 0
)
`);

function addStat(userId, field) {
    db.run(
        `INSERT INTO stats (userId, ${field}) VALUES (?,1)
         ON CONFLICT(userId)
         DO UPDATE SET ${field}=${field}+1`,
        [userId]
    );
}

function getStats(userId) {
    return new Promise(resolve => {
        db.get(
            "SELECT * FROM stats WHERE userId=?",
            [userId],
            (err, row) => {
                resolve(
                    row || {
                        tickets: 0,
                        bans: 0,
                        kicks: 0,
                        timeouts: 0
                    }
                );
            }
        );
    });
}

// ------------------ BAN TRACK ------------------

client.on(Events.GuildBanAdd, async ban => {
    try {
        const logs = await ban.guild.fetchAuditLogs({
            type: AuditLogEvent.MemberBanAdd,
            limit: 1
        });

        const entry = logs.entries.first();
        if (entry?.executor) {
            addStat(entry.executor.id, "bans");
        }
    } catch {}
});

// ------------------ KICK TRACK ------------------

client.on(Events.GuildMemberRemove, async member => {
    try {
        const logs = await member.guild.fetchAuditLogs({
            type: AuditLogEvent.MemberKick,
            limit: 1
        });

        const entry = logs.entries.first();

        if (
            entry &&
            entry.target.id === member.id &&
            Date.now() - entry.createdTimestamp < 5000
        ) {
            addStat(entry.executor.id, "kicks");
        }
    } catch {}
});

// ------------------ TIMEOUT TRACK ------------------

client.on(Events.GuildMemberUpdate, async (oldMember, newMember) => {

    const oldTime = oldMember.communicationDisabledUntilTimestamp;
    const newTime = newMember.communicationDisabledUntilTimestamp;

    if (!oldTime && newTime) {

        try {

            const logs = await newMember.guild.fetchAuditLogs({
                type: AuditLogEvent.MemberUpdate,
                limit: 1
            });

            const entry = logs.entries.first();

            if (entry?.executor) {
                addStat(entry.executor.id, "timeouts");
            }

        } catch {}

    }

});

// ------------------ TICKET TRACK ------------------

const SUPPORT_CATEGORY = "୧ ׅ ۫︰𐑖💳𐑐︲・Support";

client.on(Events.ChannelCreate, async channel => {

    if (!channel.guild) return;

    if (
        channel.parent &&
        channel.parent.name === SUPPORT_CATEGORY &&
        channel.name.includes("تذكرة")
    ) {

        setTimeout(async () => {

            try {

                const messages = await channel.messages.fetch({
                    limit: 20
                });

                const firstUser = messages.find(
                    m => !m.author.bot
                );

                if (firstUser) {
                    addStat(firstUser.author.id, "tickets");
                }

            } catch {}

        }, 5000);

    }

});

const commands = [

    new SlashCommandBuilder()
        .setName("staffstats")
        .setDescription("Shows staff stats")
        .addUserOption(option =>
            option
                .setName("user")
                .setDescription("Staff member")
                .setRequired(true)
        ),

    new SlashCommandBuilder()
        .setName("leaderboard")
        .setDescription("Shows the staff leaderboard")

].map(cmd => cmd.toJSON());

const rest = new REST({ version: "10" })
.setToken(process.env.TOKEN);

client.once("ready", async () => {

    console.log(`Logged in as ${client.user.tag}`);

    await rest.put(
        Routes.applicationGuildCommands(
            process.env.CLIENT_ID,
            process.env.GUILD_ID
        ),
        {
            body: commands
        }
    );
});
client.on(Events.InteractionCreate, async interaction => {

    if (!interaction.isChatInputCommand()) return;

    if (interaction.commandName === "staffstats") {

        const user = interaction.options.getUser("user");
        const stats = await getStats(user.id);

        return interaction.reply({

            embeds: [
                {
                    color: 0x2B2D31,
                    title: `📊 ${user.username}'s Staff Stats`,
                    fields: [
                        {
                            name: "🎫 Tickets",
                            value: String(stats.tickets),
                            inline: true
                        },
                        {
                            name: "🔨 Bans",
                            value: String(stats.bans),
                            inline: true
                        },
                        {
                            name: "👢 Kicks",
                            value: String(stats.kicks),
                            inline: true
                        },
                        {
                            name: "⏳ Timeouts",
                            value: String(stats.timeouts),
                            inline: true
                        },
                        {
                            name: "⭐ Total",
                            value: String(
                                stats.tickets +
                                stats.bans +
                                stats.kicks +
                                stats.timeouts
                            ),
                            inline: false
                        }
                    ]
                }
            ]

        });

    }

    if (interaction.commandName === "leaderboard") {

        db.all(
            "SELECT * FROM stats",
            [],
            (err, rows) => {

                if (!rows || !rows.length) {
                    return interaction.reply("No staff stats recorded yet.");
                }

                const sorted = rows
                    .map(r => ({
                        id: r.userId,
                        tickets: r.tickets,
                        bans: r.bans,
                        kicks: r.kicks,
                        timeouts: r.timeouts,
                        total:
                            r.tickets +
                            r.bans +
                            r.kicks +
                            r.timeouts
                    }))
                    .sort((a, b) => b.total - a.total)
                    .slice(0, 10);

                const description = sorted
                    .map((r, i) =>
                        `**${i + 1}.** <@${r.id}>
🎫 ${r.tickets} | 🔨 ${r.bans} | 👢 ${r.kicks} | ⏳ ${r.timeouts}
⭐ **${r.total} Total**`
                    )
                    .join("\n\n");

                interaction.reply({

                    embeds: [
                        {
                            color: 0xFFD700,
                            title: "🏆 Staff Leaderboard",
                            description
                        }
                    ]

                });

            }
        );

    }

});

client.login(process.env.TOKEN);