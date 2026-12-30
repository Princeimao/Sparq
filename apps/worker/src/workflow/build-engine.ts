import { prisma } from "../config/prisma";
import type { LlmService } from "../services/llm.service";
// Store
import { SqlConversationStore } from "../services/store/sql.conversation.store";

// Repositories
import { CustomerRepository } from "../repository/customer.repository";
import { ProductRepository } from "../repository/product.repository";
import { OrderRepository } from "../repository/order.repository";
import { ServiceRepository } from "../repository/service.repository";
import { BookingRepository } from "../repository/booking.repository";
import { ResourceRepository } from "../repository/resource.repository";
import { FlowRepository } from "../repository/flow.repository";

// Handlers
import { OrderHandler } from "../workflow/order/order.handler";
import { AppointmentHandler } from "../workflow/appointment/appointment.handler";
import { ReservationHandler } from "../workflow/reservation/reservation.handler";
import { GreetingHandler } from "../workflow/greeting/greeting.handler";
import {
  GoodbyeHandler,
  HelpHandler,
  UnknownHandler,
} from "../workflow/system/system.handlers";

// Engine & Registry
import { WorkflowEngine } from "../workflow/workflow.engine";
import { WorkflowRegistry } from "../workflow/workflow.registry";
import { Intent } from "../types/intent";
import { getBusinessCapabilities } from "../services/business-capabilities";

export function buildEngine(
  customerId: string,
  llmService: Pick<LlmService, "parseIntent">,
): WorkflowEngine {
  const conversationStore = new SqlConversationStore(prisma, customerId);
  const customerRepo = new CustomerRepository();
  const productRepo = new ProductRepository();
  const orderRepo = new OrderRepository();
  const serviceRepo = new ServiceRepository();
  const bookingRepo = new BookingRepository();
  const resourceRepo = new ResourceRepository();
  const flowRepo = new FlowRepository();

  // Handlers
  const orderHandler = new OrderHandler(
    productRepo,
    customerRepo,
    orderRepo,
    flowRepo,
    conversationStore,
  );

  const appointmentHandler = new AppointmentHandler(
    serviceRepo,
    bookingRepo,
    resourceRepo,
    customerRepo,
    flowRepo,
    conversationStore,
  );

  const reservationHandler = new ReservationHandler(
    customerRepo,
    serviceRepo,
    bookingRepo,
    resourceRepo,
    conversationStore,
  );

  // Registry — handlers declare their own intents, modules and menu
  // entries, so adding a flow is one register() call (plus an optional
  // registerModule() for gate-only intents with no runnable handler yet).
  const registry = new WorkflowRegistry();
  registry
    .register(new GreetingHandler())
    .register(new GoodbyeHandler())
    .register(new HelpHandler())
    .register(new UnknownHandler())
    .register(orderHandler)
    .register(appointmentHandler)
    .register(reservationHandler)
    .registerModule([Intent.CANCEL_ORDER, Intent.ORDER_STATUS], "products")
    .registerModule(
      [Intent.RESCHEDULE_APPOINTMENT, Intent.CANCEL_APPOINTMENT],
      "bookings",
    )
    .registerModule([Intent.CANCEL_RESERVATION], "bookings");

  return new WorkflowEngine(conversationStore, llmService, registry, (id) =>
    getBusinessCapabilities(prisma, id),
  );
}
