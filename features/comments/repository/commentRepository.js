import Comment from "../model/commentModel.js";

export const commentRepository = {
  listForProblem: (slug) => Comment.find({ problemSlug: slug })
    .populate("user", "name username photoUrl").sort({ createdAt: -1 }),
  findById: (id) => Comment.findById(id),
  async create(data) {
    const comment = await Comment.create(data);
    return comment.populate("user", "name username photoUrl");
  },
  remove: (comment) => comment.deleteOne(),
};
