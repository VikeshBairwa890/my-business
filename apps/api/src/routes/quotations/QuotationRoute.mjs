import { Router } from 'express';
import { QuotationController } from '../../controllers/quotations/QuotationController.mjs';

const quotationRouter = Router();

quotationRouter.get('/', QuotationController.getAll);
quotationRouter.post('/', QuotationController.create);
quotationRouter.put('/:id', QuotationController.update);
quotationRouter.delete('/:id', QuotationController.remove);

export default quotationRouter;
