import { addBox, type Actor, type Channel } from "../hommio/brand-console.js";
import {
  changeBox,
  changeBrandCapacity,
  orderDetail,
  detailForOrder,
  ordersFor,
  type Workspace,
} from "./workflows.js";

export function openOrder(workspace: Workspace, orderId: string) {
  return orderCard(orderDetail(workspace, orderId));
}

function orderCard(detail: ReturnType<typeof orderDetail>) {
  return {
    id: detail.id,
    orderNumber: detail.orderNumber,
    channel: detail.channel,
    ...(detail.channelRegistrationPending && { channelRegistrationPending: true as const }),
    quantity: detail.quantity,
    amount: detail.amount,
    totalAmount: detail.totalAmount,
    currency: detail.currency,
    modules: [...detail.modules],
    template: detail.template,
    shipping: detail.address,
    stage: detail.stage,
    designs: detail.designs.map((design) => ({ side: design.side, imageUrl: design.imageUrl })),
    ...(detail.demo ? { demo: detail.demo } : {}),
    quantityEditable: detail.quantityEditable,
    priceEditable: false as const,
  };
}

export function openOrders(workspace: Pick<Workspace, "orders">, channel: Channel) {
  return {
    channel,
    orders: ordersFor(workspace, channel).map((order) => orderCard(detailForOrder(order))),
  };
}

export function openBatches(workspace: Workspace, channel: Channel) {
  return {
    channel,
    defaultCapacity: workspace.console.defaultBoxCapacity,
    capacityEditable: false as const,
    orders: ordersFor(workspace, channel).map((order) => ({
      id: order.id,
      boxes: workspace.console.boxes
        .filter((box) => box.orderId === order.id)
        .map((box) => ({
          id: box.id,
          boxCode: box.code,
          orderId: box.orderId,
          capacity: box.capacity,
          capacityEditable: false as const,
          sns: workspace.cards.filter((card) => card.boxId === box.id).map((card) => card.sn),
        })),
    })),
  };
}

export function lookupSn(workspace: Workspace, sn: string, channel?: Channel) {
  const cards = workspace.cards.filter((card) => card.sn === sn);
  if (cards.length !== 1) throw new Error("SN 必须对应唯一箱子");
  const box = workspace.console.boxes.find((item) => item.id === cards[0]?.boxId);
  if (!box) throw new Error("找不到箱子");
  if (channel && !workspace.orders.some(order => order.id === box.orderId && order.channel === channel && !order.channelRegistrationPending)) {
    throw new Error("Serial number is not registered in this channel");
  }
  return {
    sn,
    boxId: box.id,
    orderId: box.orderId,
    capacity: box.capacity,
    sns: workspace.cards.filter((card) => card.boxId === box.id).map((card) => card.sn),
  };
}

export type InsertCommand =
  | { action: "set-box-capacity"; actor: Actor; boxId: string; capacity: number }
  | { action: "set-brand-default"; actor: Actor; capacity: number }
  | { action: "add-box"; actor: Actor; orderId: string }
  | { action: "set-order-quantity"; actor: Actor; orderId: string; quantity: number };

export function applyAdminInsertCommand(workspace: Workspace, command: InsertCommand): Workspace {
  if (command.action === "set-order-quantity") {
    void command.orderId;
    void command.quantity;
    void command.actor;
    throw new Error("不能修改订单数量");
  }
  if (command.action === "add-box") {
    if (command.actor !== "hommio") throw new Error("品牌不能修改箱规");
    addBox(workspace.console, command.orderId);
    return workspace;
  }
  if (command.action === "set-box-capacity") {
    return changeBox(workspace, command.boxId, command.capacity, command.actor);
  }
  return changeBrandCapacity(workspace, command.capacity, command.actor);
}
