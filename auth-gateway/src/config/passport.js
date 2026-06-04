const passport = require('passport');
const { Strategy: GoogleStrategy } = require('passport-google-oauth20');
const { Strategy: GitHubStrategy } = require('passport-github2');
const logger = require('../utils/logger');

function configurePassport() {
  // Google OAuth2
  passport.use(new GoogleStrategy(
    {
      clientID: process.env.GOOGLE_CLIENT_ID,
      clientSecret: process.env.GOOGLE_CLIENT_SECRET,
      callbackURL: process.env.GOOGLE_CALLBACK_URL,
    },
    async (accessToken, refreshToken, profile, done) => {
      try {
        const user = {
          id: `google:${profile.id}`,
          email: profile.emails?.[0]?.value,
          displayName: profile.displayName,
          provider: 'google',
        };
        logger.info('Google OAuth login', { email: user.email });
        return done(null, user);
      } catch (err) {
        return done(err);
      }
    }
  ));

  // GitHub OAuth2
  passport.use(new GitHubStrategy(
    {
      clientID: process.env.GITHUB_CLIENT_ID,
      clientSecret: process.env.GITHUB_CLIENT_SECRET,
      callbackURL: process.env.GITHUB_CALLBACK_URL,
    },
    async (accessToken, refreshToken, profile, done) => {
      try {
        const user = {
          id: `github:${profile.id}`,
          email: profile.emails?.[0]?.value,
          displayName: profile.displayName || profile.username,
          provider: 'github',
        };
        logger.info('GitHub OAuth login', { email: user.email });
        return done(null, user);
      } catch (err) {
        return done(err);
      }
    }
  ));

  passport.serializeUser((user, done) => done(null, user));
  passport.deserializeUser((user, done) => done(null, user));
}

module.exports = { configurePassport };
