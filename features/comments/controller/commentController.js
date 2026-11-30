import { commentService } from "../service/commentService.js";

const respond = async (res, status, action) => {
  try {
    return res.status(status).json(await action());
  } catch (error) {
    if (!error.statusCode) console.error(error);
    return res.status(error.statusCode || 500).json({
      message: error.statusCode ? error.message : "Server error",
    });
  }
};
export const getComments = (req, res) =>
  respond(res, 200, () => commentService.list(req.params.slug));
export const addComment = (req, res) =>
  respond(res, 201, () => commentService.add({
    slug: req.params.slug, text: req.body.text, userId: req.userId,
  }));
export const deleteComment = (req, res) =>
  respond(res, 200, () => commentService.remove({ id: req.params.id, userId: req.userId }));
