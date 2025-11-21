import 'dotenv/config';
import { TableClient, odata, AzureSASCredential, TableServiceClient } from "@azure/data-tables";
const conn = process.env.TABLE_CONN;
const tableName = process.env.TABLE_NAME || "Orders";
// 선택: 연결 문자열 대신 SAS 사용 시 (예시)
// const accountUrl = "https://sttablelab12345.table.core.windows.net";
// const sas = "<sv=...&sig=...>";
// const tableClient = new TableClient(`${accountUrl}`, tableName, new AzureSASCredential(sas));
const tableClient = TableClient.fromConnectionString(conn, tableName);
async function ensureTable() {
  // 서비스 클라이언트로 테이블 생성 보장
  const svc = TableServiceClient.fromConnectionString(conn);
  await svc.createTable(tableName).catch(() => {});
}
async function basicCrud() {
  // Insert (createEntity)
  const entity = {
    partitionKey: "shopA",
    rowKey: "0001",
    sku: "SKU-100",
    price: 15000,
    status: "NEW",
    createdAt: new Date().toISOString()
  };
  await tableClient.createEntity(entity);
// Get
  const got = await tableClient.getEntity("shopA", "0001");
  console.log("GET ETag:", got.etag);
// Merge(업서트 병합): 기존 필드 유지 + 변경 필드만 반영
  await tableClient.upsertEntity(
    { partitionKey: "shopA", rowKey: "0001", status: "PAID", updatedAt: new Date().toISOString() },
    "Merge"
  );
// Replace(전체 교체): 누락 속성은 제거됨
  await tableClient.upsertEntity(
    { partitionKey: "shopA", rowKey: "0001", sku: "SKU-100", price: 17500, status: "PAID" },
    "Replace"
  );
// Optimistic Concurrency: ETag가 일치할 때만 업데이트
  const current = await tableClient.getEntity("shopA", "0001");
  try {
    await tableClient.updateEntity(
      { partitionKey: "shopA", rowKey: "0001", status: "SHIPPED" },
      "Merge",
      { etag: current.etag, matchCondition: "IfMatch" }
    );
  } catch (e) {
    console.error("ETag mismatch, concurrent update detected:", e.message);
  }
// Query with OData
  const filter = odata`PartitionKey eq ${"shopA"} and price ge ${10000}`;
  const rows = tableClient.listEntities({ queryOptions: { filter, top: 50 } });
  for await (const r of rows) console.log("QUERY:", r.partitionKey, r.rowKey, r.status, r.price);
// Delete
  await tableClient.deleteEntity("shopA", "0001");
}
async function batchTransaction() {
  const pk = "shopB";

  // 1차 배치: 생성만
  await tableClient.submitTransaction([
    ["create", { partitionKey: pk, rowKey: "A001", sku: "S-1", price: 1000 }],
    ["create", { partitionKey: pk, rowKey: "A002", sku: "S-2", price: 2000 }],
  ]);

  // 2차 배치: A001 업데이트, A002 삭제
  await tableClient.submitTransaction([
    ["upsertMerge", { partitionKey: pk, rowKey: "A001", price: 1500 }],
    ["delete",      { partitionKey: pk, rowKey: "A002" }],
  ]);

  console.log("Two-phase batches committed.");
}

async function run() {
  await ensureTable();
  await basicCrud();
  await batchTransaction();
}
run().catch(console.error);
