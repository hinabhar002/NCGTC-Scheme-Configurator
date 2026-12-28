import {
  GetCurrentAuthUserResponse,
  GetStaffAuthConfigResponse,
} from "@workspace/api-zod";
import { Router, type IRouter, type Request, type Response } from "express";
import * as oidc from "openid-client";
import { getStaffAuthSetupStatus } from "../lib/mysql-staff-auth";
import {
  clearSessionCookies,
  createReplitAuthSession,
  createSessionId,
  deleteReplitAuthSession,
  getOidcConfig,
  getRequestOrigin,
  isNcgctStaffAccount,
  safeReturnTo,
  saveReplitAuthUser,
  setSessionCookie,
  SESSION_COOKIE,
  type ReplitAuthSession,
} from "../lib/replit-auth";

const router: IRouter = Router();
const OIDC_COOKIE_TTL_MS = 10 * 60 * 1000;

function setOidcCookie(res: Response, name: string, value: string, secure: boolean): void {
  res.cookie(name, value, {
    httpOnly: true,
    secure,
    sameSite: "lax",
    path: "/",
    maxAge: OIDC_COOKIE_TTL_MS,
  });
}

function authFailurePath(): string {
  return "/login/ncgtc-staff?authError=sign_in_failed";
}

router.get("/auth/user", (req: Request, res: Response): void => {
  const isStaff = req.isAuthenticated() && (
    process.env["DATA_STORE"] === "mysql"
      ? Boolean(req.user?.role)
      : Boolean(req.user && isNcgctStaffAccount(req.user.id))
  );
  const user = req.isAuthenticated()
    ? {
        ...req.user,
        isStaff,
        role: isStaff ? req.user.role ?? "super_admin" : null,
        isSuperAdmin: isStaff && (process.env["DATA_STORE"] === "mysql"
          ? req.user.role === "super_admin"
          : isNcgctStaffAccount(req.user.id)),
      }
    : null;
  res.json(GetCurrentAuthUserResponse.parse({ user }));
});

router.get("/auth/config", async (_req: Request, res: Response): Promise<void> => {
  if (process.env["DATA_STORE"] !== "mysql") {
    res.json(GetStaffAuthConfigResponse.parse({
      mode: "replit_oidc",
      setupRequired: false,
      bootstrapEnabled: false,
      bootstrapTokenRequired: false,
    }));
    return;
  }
  try {
    res.json(GetStaffAuthConfigResponse.parse({
      mode: "local_roles",
      ...(await getStaffAuthSetupStatus()),
    }));
  } catch {
    res.status(503).json({ error: "Staff sign-in is temporarily unavailable." });
  }
});

router.get("/login", async (req: Request, res: Response): Promise<void> => {
  if (process.env["DATA_STORE"] === "mysql") {
    res.status(404).json({ error: "Use role-based staff sign-in in this environment." });
    return;
  }
  try {
    const origin = getRequestOrigin(req);
    const config = await getOidcConfig();
    const callbackUrl = `${origin}/api/callback`;
    const state = oidc.randomState();
    const nonce = oidc.randomNonce();
    const codeVerifier = oidc.randomPKCECodeVerifier();
    const codeChallenge = await oidc.calculatePKCECodeChallenge(codeVerifier);
    const redirectTo = oidc.buildAuthorizationUrl(config, {
      redirect_uri: callbackUrl,
      scope: "openid email profile offline_access",
      code_challenge: codeChallenge,
      code_challenge_method: "S256",
      prompt: "login consent",
      state,
      nonce,
    });

    const secure = origin.startsWith("https://");
    setOidcCookie(res, "code_verifier", codeVerifier, secure);
    setOidcCookie(res, "nonce", nonce, secure);
    setOidcCookie(res, "state", state, secure);
    setOidcCookie(res, "return_to", safeReturnTo(req.query.returnTo), secure);
    res.redirect(redirectTo.href);
  } catch (error) {
    req.log.warn(
      { errorName: error instanceof Error ? error.name : "Error" },
      "Replit sign-in could not start",
    );
    res.status(503).json({ error: "Replit sign-in is not available right now." });
  }
});

router.get("/callback", async (req: Request, res: Response): Promise<void> => {
  try {
    const origin = getRequestOrigin(req);
    const callbackUrl = `${origin}/api/callback`;
    const codeVerifier: unknown = req.cookies?.["code_verifier"];
    const nonce: unknown = req.cookies?.["nonce"];
    const expectedState: unknown = req.cookies?.["state"];
    const returnTo = safeReturnTo(req.cookies?.["return_to"]);
    if (
      typeof codeVerifier !== "string" ||
      typeof nonce !== "string" ||
      typeof expectedState !== "string"
    ) {
      clearSessionCookies(res);
      res.redirect(authFailurePath());
      return;
    }

    const currentUrl = new URL(req.originalUrl, origin);
    let tokens: oidc.TokenEndpointResponse & oidc.TokenEndpointResponseHelpers;
    try {
      tokens = await oidc.authorizationCodeGrant(await getOidcConfig(), currentUrl, {
        pkceCodeVerifier: codeVerifier,
        expectedNonce: nonce,
        expectedState,
        idTokenExpected: true,
      });
    } catch (error) {
      req.log.warn(
        { errorName: error instanceof Error ? error.name : "Error" },
        "Replit sign-in callback was rejected",
      );
      clearSessionCookies(res);
      res.redirect(authFailurePath());
      return;
    }

    const claims = tokens.claims();
    if (!claims || typeof claims.sub !== "string" || !claims.sub) {
      clearSessionCookies(res);
      res.redirect(authFailurePath());
      return;
    }

    const user = {
      id: claims.sub,
      email: typeof claims.email === "string" ? claims.email : null,
      firstName: typeof claims["first_name"] === "string" ? claims["first_name"] : null,
      lastName: typeof claims["last_name"] === "string" ? claims["last_name"] : null,
      profileImageUrl:
        typeof claims["profile_image_url"] === "string"
          ? claims["profile_image_url"]
          : typeof claims["picture"] === "string"
            ? claims["picture"]
            : null,
    };
    await saveReplitAuthUser(user);

    const now = Math.floor(Date.now() / 1000);
    const session: ReplitAuthSession = {
      user,
      access_token: tokens.access_token,
      ...(tokens.refresh_token ? { refresh_token: tokens.refresh_token } : {}),
      ...(tokens.expiresIn()
        ? { expires_at: now + tokens.expiresIn()! }
        : typeof claims.exp === "number"
          ? { expires_at: claims.exp }
          : {}),
    };
    const sid = createSessionId();
    await createReplitAuthSession(sid, session);

    clearSessionCookies(res);
    setSessionCookie(res, sid, origin.startsWith("https://"));
    res.redirect(returnTo);
  } catch (error) {
    req.log.warn(
      { errorName: error instanceof Error ? error.name : "Error" },
      "Replit sign-in could not be completed",
    );
    clearSessionCookies(res);
    res.redirect(authFailurePath());
  }
});

router.get("/logout", async (req: Request, res: Response): Promise<void> => {
  let returnTo = "/";
  let origin: string;
  try {
    origin = getRequestOrigin(req);
    returnTo = safeReturnTo(req.query.returnTo);
  } catch {
    clearSessionCookies(res);
    res.redirect("/");
    return;
  }

  const sid: unknown = req.cookies?.[SESSION_COOKIE];
  if (typeof sid === "string" && sid) {
    try {
      await deleteReplitAuthSession(sid);
    } catch (error) {
      req.log.warn(
        { errorName: error instanceof Error ? error.name : "Error" },
        "Replit session could not be removed during sign-out",
      );
    }
  }
  clearSessionCookies(res);

  try {
    const endSessionUrl = oidc.buildEndSessionUrl(await getOidcConfig(), {
      client_id: process.env["REPL_ID"] || "",
      post_logout_redirect_uri: new URL(returnTo, `${origin}/`).href,
    });
    res.redirect(endSessionUrl.href);
  } catch {
    res.redirect(returnTo);
  }
});

export default router;
