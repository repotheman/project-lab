import com.labbuddy.order.domain.OrderItemStatus;
import com.labbuddy.order.dto.request.BookingPreviewRequest;
import com.labbuddy.order.repository.BookingPreviewRepository;
import com.labbuddy.shared.tenancy.TenantTransactions.Scope;
import java.util.List;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;

/** Source-file test runner against a disposable Reception stack with an authenticated fixture ticket. */
class ReceptionStatusCheck {
    public static void main(String[] args) {
        String url=System.getenv("RECEPTION_STATUS_JDBC");
        if (url==null || !url.matches("jdbc:postgresql://127[.]0[.]0[.]1:55482/phase6_final_v[0-9]+"))
            throw new IllegalArgumentException("Use the isolated Reception database");
        UUID[] values=java.util.Arrays.stream(System.getenv("RECEPTION_STATUS_SCOPE").split("[|]"))
            .map(UUID::fromString).toArray(UUID[]::new);
        var source=new DriverManagerDataSource(url,"lab_runtime",System.getenv("DB_PASSWORD"));
        var db=new JdbcTemplate(source);
        var repository=new BookingPreviewRepository(db);
        var transaction=new TransactionTemplate(new DataSourceTransactionManager(source));
        var scope=new Scope(values[0],values[1],values[2],"Synthetic rollback verification");
        transaction.executeWithoutResult(status->{
            db.queryForMap("""
                SELECT set_config('lab.org',?,true),set_config('lab.branch',?,true),
                       set_config('lab.actor',?,true),set_config('lab.ticket',?,true),set_config('lab.revision',?,true)
                """,values[1].toString(),values[2].toString(),values[0].toString(),values[3].toString(),values[4].toString());
            var visit=repository.visit(scope,values[5]);
            var order=repository.order(scope,visit,new BookingPreviewRequest(values[5],null,false,List.of(values[6])));
            var item=repository.item(scope,order,1,values[6],null,null).orElseThrow().itemId();
            reject(422,()->repository.advance(scope,order,item,1,OrderItemStatus.COMPLETED,"Skip state"));
            reject(404,()->repository.advance(scope,UUID.randomUUID(),item,1,OrderItemStatus.IN_PROGRESS,"Wrong order"));
            repository.advance(scope,order,item,1,OrderItemStatus.IN_PROGRESS,"Synthetic start");
            reject(409,()->repository.advance(scope,order,item,1,OrderItemStatus.IN_PROGRESS,"Duplicate transition"));
            boolean fail=Boolean.parseBoolean(System.getenv("RECEPTION_STATUS_FAIL"));
            try {
                repository.advance(scope,order,item,2,OrderItemStatus.COMPLETED,"Synthetic completion");
                if (fail) throw new AssertionError("Expected a database failure during status append");
            } catch (org.springframework.dao.DataAccessException failure) {
                if (!fail || !failure.getMostSpecificCause().getMessage().contains("Isolated transition fault")) throw failure;
            }
            if (!fail) {
                var states=db.queryForList("SELECT state FROM laboratory_order_item_status WHERE item_id=? ORDER BY revision",
                    String.class,item);
                if (!states.equals(List.of("BOOKED","IN_PROGRESS","COMPLETED"))) throw new AssertionError(states);
            }
            status.setRollbackOnly();
        });
        System.out.println("PASS scoped status lifecycle verification and rollback");
    }

    private static void reject(int status,Runnable action) {
        try {
            action.run();
            throw new AssertionError("Expected HTTP "+status);
        } catch (ResponseStatusException failure) {
            if (failure.getStatusCode().value()!=status) throw failure;
        }
    }
}
