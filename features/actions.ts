"use client";

// Browser entry point for Server Actions: same names, but failures are thrown
// here with a readable message. Import from this file, not from server/actions.
import * as server from "@/server/actions";
import { unwrapAction } from "@/lib/user-error";

export const getProdBootstrap = unwrapAction(server.getProdBootstrap);
export const saveProfileDraft = unwrapAction(server.saveProfileDraft);
export const finalizeOnboarding = unwrapAction(server.finalizeOnboarding);
export const updateProfileSection = unwrapAction(server.updateProfileSection);
export const checkSlugAvailable = unwrapAction(server.checkSlugAvailable);
export const recordProfileAvatar = unwrapAction(server.recordProfileAvatar);
export const recordProfileDemo = unwrapAction(server.recordProfileDemo);
export const saveOffer = unwrapAction(server.saveOffer);
export const toggleOfferArchive = unwrapAction(server.toggleOfferArchive);
export const saveOpenVerse = unwrapAction(server.saveOpenVerse);
export const setOpenVerseStatus = unwrapAction(server.setOpenVerseStatus);
export const applyToVerse = unwrapAction(server.applyToVerse);
export const sendProposalAction = unwrapAction(server.sendProposalAction);
export const transitionProposalAction = unwrapAction(server.transitionProposalAction);
export const activatePaymentAction = unwrapAction(server.activatePaymentAction);
export const startPayoutOnboarding = unwrapAction(server.startPayoutOnboarding);
export const refreshPayoutStatus = unwrapAction(server.refreshPayoutStatus);
export const contributionActionServer = unwrapAction(server.contributionActionServer);
export const cancelCollaborationAction = unwrapAction(server.cancelCollaborationAction);
export const sendMessageAction = unwrapAction(server.sendMessageAction);
export const toggleBlockAction = unwrapAction(server.toggleBlockAction);
export const reportAction = unwrapAction(server.reportAction);
export const leaveReviewAction = unwrapAction(server.leaveReviewAction);
export const updateApplicationStatus = unwrapAction(server.updateApplicationStatus);
