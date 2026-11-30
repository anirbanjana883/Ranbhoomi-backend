import { tagRepository } from "../repository/tagRepository.js";

export const tagService = {
  getProblemTags: () => [...tagRepository.getProblemTags()].sort(),
  getCompanyTags: () => [...tagRepository.getCompanyTags()].sort(),
};
