import { commentRepository } from "../repository/commentRepository.js";
import { ApiError } from "../../../utils/ApiError.js";

export const createCommentService = (comments = commentRepository) => ({
  list: (slug) => comments.listForProblem(slug),
  async add({ slug, text, userId }) {
    if (!text || !text.trim()) throw new ApiError(400, "Comment cannot be empty");
    return comments.create({ user: userId, problemSlug: slug, text });
  },
  async remove({ id, userId }) {
    const comment = await comments.findById(id);
    if (!comment) throw new ApiError(404, "Comment not found");
    if (comment.user.toString() !== userId) {
      throw new ApiError(403, "Not authorized to delete this comment");
    }
    await comments.remove(comment);
    return { message: "Comment deleted" };
  },
});
export const commentService = createCommentService();
