import { ALLOWED_COMPANY_TAGS } from "../../../config/companyTags.js";
import { ALLOWED_PROBLEM_TAGS } from "../../../config/problemTags.js";

export const tagRepository = {
  getProblemTags: () => ALLOWED_PROBLEM_TAGS,
  getCompanyTags: () => ALLOWED_COMPANY_TAGS,
};
