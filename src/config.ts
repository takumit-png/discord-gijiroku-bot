import dotenv from 'dotenv';
dotenv.config();

export const config = {
  discordToken: process.env.DISCORD_TOKEN || '',
  clientId: process.env.CLIENT_ID || '',
  guildId: process.env.GUILD_ID || '', // Optional: for guild-specific slash commands
  openaiApiKey: process.env.OPENAI_API_KEY || '',
  recordingSegmentMinutes: parseInt(process.env.RECORDING_SEGMENT_MINUTES || '5', 10),
  tempDir: './temp',
};

if (!config.discordToken || !config.openaiApiKey) {
  console.warn('Missing DISCORD_TOKEN or OPENAI_API_KEY in .env file');
}
