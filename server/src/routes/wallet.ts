import { Router } from "express";
import { db, eq, desc, and, asc, wallets, walletTransactions, walletTopupRequests, paymentMethods, siteSettings } from "../db";
import { authMiddleware } from "../lib/auth";

const router = Router();

router.get("/wallet", authMiddleware, async (req, res) => {
  try {
    const userId = (req as any).user.id;
    const [wallet, transactions, topupRequests, setting] = await Promise.all([
      db.select().from(wallets).where(eq(wallets.userId, userId)).limit(1),
      db.select().from(walletTransactions).leftJoin(wallets, eq(walletTransactions.walletId, wallets.id))
        .where(eq(wallets.userId, userId)).orderBy(desc(walletTransactions.createdAt)).limit(20),
      db.select().from(walletTopupRequests).leftJoin(paymentMethods, eq(walletTopupRequests.paymentMethodId, paymentMethods.id))
        .where(eq(walletTopupRequests.userId, userId)).orderBy(desc(walletTopupRequests.createdAt)).limit(10),
      db.select().from(siteSettings).where(eq(siteSettings.key, "walletEnabled")).limit(1),
    ]);
    res.json({ wallet: wallet[0] || null, transactions, topupRequests, walletEnabled: setting[0]?.value === "true" });
  } catch (err) {
    req.log.error(err);
    res.status(500).json({ error: "Server error" });
  }
});

router.post("/wallet/topup", authMiddleware, async (req, res) => {
  try {
    const userId = (req as any).user.id;
    const lang = req.body.lang || "ar";
    const { paymentMethodId, amount, transactionRef, proofUrl } = req.body;

    const walletSetting = await db.select().from(siteSettings).where(eq(siteSettings.key, "walletEnabled")).limit(1);
    if (walletSetting[0]?.value !== "true") {
      res.status(400).json({ error: lang === "ar" ? "المحفظة غير مفعّلة حالياً" : "Wallet is not enabled" });
      return;
    }

    const parsedAmount = Number(amount);
    if (!paymentMethodId || !parsedAmount || parsedAmount <= 0) {
      res.status(400).json({ error: lang === "ar" ? "يرجى إدخال المبلغ وطريقة الشحن" : "Amount and payment method are required" });
      return;
    }

    const ref = typeof transactionRef === "string" ? transactionRef.trim() : "";
    const proof = typeof proofUrl === "string" ? proofUrl.trim() : "";
    if (!ref && !proof) {
      res.status(400).json({
        error: lang === "ar"
          ? "يرجى رفع صورة التحويل أو إدخال رقم العملية"
          : "Please upload a transfer screenshot or enter a transaction reference",
      });
      return;
    }

    const method = await db.select().from(paymentMethods)
      .where(and(eq(paymentMethods.id, paymentMethodId), eq(paymentMethods.isActive, true)))
      .limit(1);
    if (!method[0]) {
      res.status(400).json({ error: lang === "ar" ? "طريقة الشحن غير متاحة" : "Recharge method is not available" });
      return;
    }

    const [topup] = await db.insert(walletTopupRequests).values({
      userId,
      paymentMethodId,
      amount: parsedAmount,
      transactionRef: ref || null,
      proofUrl: proof || null,
    }).returning();

    res.status(201).json({ topup });
  } catch (err) {
    req.log.error(err);
    res.status(500).json({ error: "Server error" });
  }
});

router.get("/payment-methods", async (req, res) => {
  try {
    const methods = await db.select().from(paymentMethods)
      .where(eq(paymentMethods.isActive, true))
      .orderBy(asc(paymentMethods.sortOrder));
    res.json({ paymentMethods: methods });
  } catch (err) {
    req.log.error(err);
    res.status(500).json({ error: "Server error" });
  }
});

export default router;
