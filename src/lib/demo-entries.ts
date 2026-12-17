import type { WorkspaceBriefEntry } from "./workspace-helpers";

export const DEMO_ENTRIES: WorkspaceBriefEntry[] = [
  {
    id: "demo-bid-nordic",
    isDemo: true,
    sourceUrl: "https://example.org/rfps/nordic-open-climate-2027",
    buyer: "Nordic Open Climate Data Foundation",
    addedAt: "Demo entry",
    analysis: {
      decision: "Bid",
      decisionReason:
        "Eligible — overseas participation is permitted, deadline is open, and all stated mandatory requirements are verified against the BRNND profile.",
      deadlineStatus: "open",
      unsupportedFields: [],
      projectName: {
        value: "Nordic Open Climate Data Portal — Brand Identity & Website",
        supportingText:
          "REQUEST FOR PROPOSALS: Nordic Open Climate Data Portal — Brand Identity & Website",
      },
      submissionMethod: {
        value: "email",
        supportingText:
          "Proposals must be submitted in PDF format via email to proposals@nordicopenclimate.example.org no later than February 15, 2027, 17:00 UTC.",
      },
      inquiriesEmails: [],
      submissionEmails: {
        status: "verified",
        value: [
          {
            email: "proposals@nordicopenclimate.example.org",
            purpose: "all_proposals",
            instruction: "Submit complete proposal in PDF format.",
            supportingText:
              "Proposals must be submitted in PDF format via email to proposals@nordicopenclimate.example.org no later than February 15, 2027, 17:00 UTC.",
          },
        ],
        supportingText:
          "Proposals must be submitted in PDF format via email to proposals@nordicopenclimate.example.org no later than February 15, 2027, 17:00 UTC.",
      },
      deadline: {
        value: "February 15, 2027, 17:00 UTC",
        supportingText:
          "Proposals must be submitted in PDF format via email to proposals@nordicopenclimate.example.org no later than February 15, 2027, 17:00 UTC.",
      },
      deadlineCandidates: [
        {
          value: "February 15, 2027, 17:00 UTC",
          dateIso: "2027-02-15",
          time24h: "17:00",
          timezone: "UTC",
          page: null,
          supersededByAddendum: false,
          addendumNote: null,
          supportingText:
            "Proposals must be submitted in PDF format via email to proposals@nordicopenclimate.example.org no later than February 15, 2027, 17:00 UTC.",
        },
      ],
      questionDeadlines: [],
      overseasEligibility: {
        status: "eligible",
        supportingText:
          "This tender is open to both domestic and overseas/international agencies worldwide.",
      },
      eligibilityRules: {
        value: [
          {
            rule: "Open to domestic and overseas/international agencies worldwide.",
            category: "geography",
            isWaiver: false,
            status: "verified",
            reason: "BRNND is an international/overseas studio.",
            supportingText:
              "This tender is open to both domestic and overseas/international agencies worldwide.",
          },
          {
            rule: "No prior certifications or client references required at proposal stage.",
            category: "certification",
            isWaiver: true,
            status: "verified",
            reason: "Explicitly waived / not required by the brief.",
            supportingText:
              "No prior certifications, security clearances, or client references are required at the proposal stage.",
          },
          {
            rule: "Remote brand identity, UI/UX design, and web development delivery.",
            category: "capability",
            isWaiver: false,
            status: "verified",
            reason: "Matches BRNND verified capabilities.",
            supportingText:
              "Brand strategy and visual identity system, UI/UX design, responsive web development delivered remotely.",
          },
        ],
        supportingText:
          "This tender is open to both domestic and overseas/international agencies worldwide.",
      },
    },
  },
  {
    id: "demo-ask-ilri",
    isDemo: true,
    sourceUrl:
      "https://www.ilri.org/tenders/design-development-and-launch-transformed-ilri-corporate-website-ilriorg-post-launch",
    buyer: "International Livestock Research Institute (ILRI)",
    addedAt: "Demo entry",
    analysis: {
      decision: "Ask",
      decisionReason:
        "Needs review — overseas participation is allowed, but mandatory registration/financial documents and 3 client references are unverified, and 1 email excerpt has PDF kerning split flagged for review.",
      deadlineStatus: "open",
      unsupportedFields: [
        {
          field: "submissionEmails[1]",
          page: 1,
          excerpt:
            "Financial proposal: ILRI-FinancialWebsiteDevTender@cgiar.org",
          reason:
            "Ambiguous PDF layout (kerning split in raw PDF text: 'ILR I-FinancialW ebsiteDev Tender @cgiar.or g') — verify exact address in PDF.",
        },
      ],
      projectName: {
        value:
          "Design, Development and Launch of the Transformed ILRI Corporate Website (ilri.org)",
        supportingText:
          "Design, Development and Launch of the Transformed ILRI Corporate Website (ilri.org), with Post-Launch Support and Maintenance",
      },
      submissionMethod: {
        value: "email",
        supportingText:
          "Submit the technical proposal and the financial proposal as two separate emails, by the same deadline, to the closed email addresses.",
      },
      inquiriesEmails: ["ilriprocurementkenya@cgiar.org"],
      submissionEmails: {
        status: "verified",
        value: [
          {
            email: "ILRI-TechnicalWebsiteDevTender@cgiar.org",
            purpose: "technical_proposal",
            instruction:
              "Send technical proposal and mandatory documents in PDF (must not contain any price information).",
            supportingText:
              "1. Technical proposal (send to ILRI-TechnicalWebsiteDevTender@cgiar.org)",
          },
          {
            email: "ILRI-FinancialWebsiteDevTender@cgiar.org",
            purpose: "financial_proposal",
            instruction:
              "Send signed Appendix 4 financial proposal separately in PDF + Excel format.",
            supportingText:
              "Financial proposal: ILRI-FinancialWebsiteDevTender@cgiar.org",
          },
        ],
        supportingText:
          "1. Technical proposal (send to ILRI-TechnicalWebsiteDevTender@cgiar.org)",
      },
      deadline: {
        value: "Friday, 15 January 2027, 17:00 EAT",
        supportingText: "Friday, 15 January 2027, 17:00 EAT",
      },
      deadlineCandidates: [
        {
          value: "Friday, 15 January 2027, 17:00 EAT",
          dateIso: "2027-01-15",
          time24h: "17:00",
          timezone: "EAT",
          page: 2,
          supersededByAddendum: false,
          addendumNote: null,
          supportingText: "Friday, 15 January 2027, 17:00 EAT",
        },
      ],
      questionDeadlines: [
        {
          value: "Friday, 11 December 2026, 17:00 EAT",
          page: 7,
          supportingText:
            "Requests for clarification must be sent in writing to ilriprocurementkenya@cgiar.org no later than Friday, 11 December 2026, 17:00 EAT.",
        },
      ],
      overseasEligibility: {
        status: "eligible",
        supportingText:
          "Firms registered outside Kenya may submit the equivalent document issued under the laws of their country of registration.",
      },
      eligibilityRules: {
        value: [
          {
            rule: "Firms registered outside Kenya may submit equivalent registration documents.",
            category: "registration",
            isWaiver: false,
            status: "verified",
            reason: "Overseas firms are permitted using home-country equivalents.",
            supportingText:
              "Firms registered outside Kenya may submit the equivalent document issued under the laws of their country of registration.",
          },
          {
            rule: "Certificate of incorporation, valid tax compliance certificate, and official directors/shareholders document.",
            category: "registration",
            isWaiver: false,
            status: "unclear",
            reason: "Statutory documents are not stored in the BRNND profile.",
            supportingText:
              "Certificate of incorporation or registration (or equivalent document)",
          },
          {
            rule: "Audited financial statements for 2023, 2024, and 2025.",
            category: "other",
            isWaiver: false,
            status: "unclear",
            reason: "Audited financial statements are not verified in the BRNND profile.",
            supportingText:
              "Audited financial statements for the last three (3) financial years (2023, 2024 and 2025)",
          },
          {
            rule: "At least three (3) relevant reference projects completed in the last five (5) years with contactable references.",
            category: "reference",
            isWaiver: false,
            status: "unclear",
            reason: "References are not assumed or verified in the BRNND profile.",
            supportingText:
              "At least three (3) relevant reference projects or case studies completed in the last five (5) years, with contactable references",
          },
        ],
        supportingText:
          "Firms registered outside Kenya may submit the equivalent document issued under the laws of their country of registration.",
      },
    },
  },
  {
    id: "demo-skip-friends",
    isDemo: true,
    sourceUrl:
      "https://thefriends.org/2026/11/16/request-for-proposals-website-redesign/",
    buyer: "The Friends of the Saint Paul Public Library",
    addedAt: "Demo entry",
    analysis: {
      decision: "Skip",
      decisionReason:
        "Ineligible / closed — Only firms located in Minnesota will be considered: BRNND is an overseas studio, not a Minnesota firm.",
      deadlineStatus: "open",
      unsupportedFields: [],
      projectName: {
        value: "Request for Proposals: Website Redesign (thefriends.org)",
        supportingText:
          "The Friends is requesting proposals for a full website redesign of www.thefriends.org",
      },
      submissionMethod: {
        value: "email",
        supportingText:
          "Please submit all questions and proposal materials electronically to info@thefriends.org.",
      },
      inquiriesEmails: ["info@thefriends.org"],
      submissionEmails: {
        status: "verified",
        value: [
          {
            email: "info@thefriends.org",
            purpose: "all_proposals",
            instruction:
              'Use subject line "Proposal: Website Redesign" for proposal submissions.',
            supportingText:
              "Please submit all questions and proposal materials electronically to info@thefriends.org. Please use the subject line “Question: Website RFP” or “Proposal: Website Redesign” for your respective emails.",
          },
        ],
        supportingText:
          "Please submit all questions and proposal materials electronically to info@thefriends.org.",
      },
      deadline: {
        value: "January 18, 2027",
        supportingText: "January 18, 2027: Proposals due",
      },
      deadlineCandidates: [
        {
          value: "January 18, 2027",
          dateIso: "2027-01-18",
          time24h: null,
          timezone: null,
          page: null,
          supersededByAddendum: false,
          addendumNote: null,
          supportingText: "January 18, 2027: Proposals due",
        },
      ],
      questionDeadlines: [
        {
          value: "December 11, 2026",
          page: null,
          supportingText: "December 11, 2026: Deadline to submit questions",
        },
      ],
      overseasEligibility: {
        status: "ineligible",
        supportingText: "Only firms located in Minnesota will be considered.",
      },
      eligibilityRules: {
        value: [
          {
            rule: "Only firms located in Minnesota will be considered.",
            category: "geography",
            isWaiver: false,
            status: "ineligible",
            reason: "BRNND is an overseas studio, not a Minnesota firm.",
            supportingText: "Only firms located in Minnesota will be considered.",
          },
          {
            rule: "Three references from past clients.",
            category: "reference",
            isWaiver: false,
            status: "unclear",
            reason: "References are not verified in the BRNND profile.",
            supportingText: "References: Three references from past clients.",
          },
        ],
        supportingText: "Only firms located in Minnesota will be considered.",
      },
    },
  },
];
