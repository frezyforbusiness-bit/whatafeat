"use server";

import * as handlers from "@/server/action-handlers";
import { captureException } from "@/lib/monitoring";
import { toActionResult } from "@/lib/user-error";

const report = (error: unknown) => captureException(error, { tags: { area: "server_action" } });

export const getProdBootstrap = toActionResult(handlers.getProdBootstrap, report);
export const saveProfileDraft = toActionResult(handlers.saveProfileDraft, report);
export const finalizeOnboarding = toActionResult(handlers.finalizeOnboarding, report);
export const updateProfileSection = toActionResult(handlers.updateProfileSection, report);
export const checkSlugAvailable = toActionResult(handlers.checkSlugAvailable, report);
export const recordProfileAvatar = toActionResult(handlers.recordProfileAvatar, report);
export const recordProfileDemo = toActionResult(handlers.recordProfileDemo, report);
export const saveOffer = toActionResult(handlers.saveOffer, report);
export const toggleOfferArchive = toActionResult(handlers.toggleOfferArchive, report);
export const saveOpenVerse = toActionResult(handlers.saveOpenVerse, report);
export const setOpenVerseStatus = toActionResult(handlers.setOpenVerseStatus, report);
export const applyToVerse = toActionResult(handlers.applyToVerse, report);
export const sendProposalAction = toActionResult(handlers.sendProposalAction, report);
export const transitionProposalAction = toActionResult(handlers.transitionProposalAction, report);
export const activatePaymentAction = toActionResult(handlers.activatePaymentAction, report);
export const startPayoutOnboarding = toActionResult(handlers.startPayoutOnboarding, report);
export const refreshPayoutStatus = toActionResult(handlers.refreshPayoutStatus, report);
export const contributionActionServer = toActionResult(handlers.contributionActionServer, report);
export const cancelCollaborationAction = toActionResult(handlers.cancelCollaborationAction, report);
export const sendMessageAction = toActionResult(handlers.sendMessageAction, report);
export const toggleBlockAction = toActionResult(handlers.toggleBlockAction, report);
export const reportAction = toActionResult(handlers.reportAction, report);
export const leaveReviewAction = toActionResult(handlers.leaveReviewAction, report);
export const updateApplicationStatus = toActionResult(handlers.updateApplicationStatus, report);
