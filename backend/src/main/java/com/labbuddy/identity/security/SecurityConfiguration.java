package com.labbuddy.identity.security;

import com.labbuddy.identity.service.SessionService;
import com.labbuddy.shared.exception.ApiErrors;
import java.io.IOException;
import java.util.List;
import java.util.Set;
import jakarta.servlet.*;
import jakarta.servlet.http.*;
import org.springframework.context.annotation.*;
import org.springframework.http.*;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.authentication.AnonymousAuthenticationFilter;
import org.springframework.security.web.csrf.CsrfFilter;
import org.springframework.web.filter.OncePerRequestFilter;

@Configuration
class SecurityConfiguration {
    private static final String[] PUBLIC_GET = {"/api/v1/health", "/internal/live", "/internal/openapi", "/api/v1/auth/csrf"};
    private static final String[] PUBLIC_POST = {"/api/v1/auth/login","/api/v1/auth/reset","/api/v1/auth/logout"};

    @Bean
    SecurityFilterChain security(HttpSecurity http, ApiErrors errors, SessionService sessions) throws Exception {
        return http.authorizeHttpRequests(auth -> auth
                .requestMatchers(HttpMethod.GET, PUBLIC_GET).permitAll()
                .requestMatchers(HttpMethod.POST, PUBLIC_POST).permitAll()
                .requestMatchers(HttpMethod.GET, "/api/v1/me","/api/v1/workspace").authenticated()
                .requestMatchers(HttpMethod.GET,"/api/v1/organization","/api/v1/branches","/api/v1/files/{id}").authenticated()
                .requestMatchers(HttpMethod.POST,"/api/v1/files").authenticated()
                .requestMatchers(HttpMethod.GET,"/api/v1/employees","/api/v1/permissions","/api/v1/roles").authenticated()
                .requestMatchers(HttpMethod.GET,"/api/v1/employees/{id}/access").authenticated()
                .requestMatchers(HttpMethod.POST,"/api/v1/branches","/api/v1/employees","/api/v1/roles").authenticated()
                .requestMatchers(HttpMethod.PATCH,"/api/v1/organization","/api/v1/branches/{id}","/api/v1/employees/{id}").authenticated()
                .requestMatchers(HttpMethod.PUT,"/api/v1/employees/{id}/roles","/api/v1/roles/{id}").authenticated()
                .requestMatchers(HttpMethod.POST,"/api/v1/context","/api/v1/auth/lock",
                    "/api/v1/auth/unlock","/api/v1/auth/reauth").authenticated()
                .requestMatchers(HttpMethod.GET,"/api/v1/patients/{id}","/api/v1/doctors").authenticated()
                .requestMatchers(HttpMethod.GET,"/api/v1/reception/catalog","/api/v1/reception/estimates",
                    "/api/v1/reception/estimates/{id}/revisions","/api/v1/reception/estimates/{id}/changes").authenticated()
                .requestMatchers(HttpMethod.POST,"/api/v1/reception/estimates",
                    "/api/v1/reception/estimates/{id}/revisions","/api/v1/reception/estimates/{id}/cancel",
                    "/api/v1/reception/booking-preview","/api/v1/reception/estimates/{id}/adopt",
                    "/api/v1/reception/synthetic/bookings","/api/v1/reception/synthetic/bookings/quote",
                    "/api/v1/reception/synthetic/estimates/{id}/successors").authenticated()
                .requestMatchers(HttpMethod.GET,"/api/v1/reception/synthetic/specimens",
                    "/api/v1/reception/synthetic/specimens/{id}","/api/v1/reception/synthetic/specimens/{id}/events",
                    "/api/v1/reception/synthetic/orders","/api/v1/reception/synthetic/orders/{id}",
                    "/api/v1/reception/synthetic/orders/{id}/cancel",
                    "/api/v1/reception/synthetic/orders/{id}/cancel/approval",
                    "/api/v1/reception/synthetic/orders/{id}/items/{item}/readiness",
                    "/api/v1/reception/synthetic/bookings/availability","/api/v1/reception/synthetic/specimens/scan",
                    "/api/v1/reception/synthetic/specimens/rejection-reasons",
                    "/api/v1/reception/synthetic/specimens/{id}/label-history",
                    "/api/v1/reception/synthetic/patients/{id}/visits").authenticated()
                .requestMatchers(HttpMethod.POST,"/api/v1/reception/synthetic/specimens/{id}/events/{state}").authenticated()
                .requestMatchers(HttpMethod.POST,"/api/v1/reception/synthetic/orders/{id}/cancel",
                    "/api/v1/reception/synthetic/orders/{id}/cancel/approval").authenticated()
                .requestMatchers(HttpMethod.POST,"/api/v1/reception/synthetic/specimens/{id}/recollect",
                    "/api/v1/reception/synthetic/specimens/{id}/label","/api/v1/reception/synthetic/specimens/labels").authenticated()
                .requestMatchers(HttpMethod.POST,"/api/v1/patients","/api/v1/patients/search","/api/v1/doctors").authenticated()
                .requestMatchers(HttpMethod.PATCH,"/api/v1/patients/{id}").authenticated()
                .requestMatchers(HttpMethod.GET,"/api/v1/catalog/departments","/api/v1/catalog/tests").authenticated()
                .requestMatchers(HttpMethod.GET,"/api/v1/catalog/tests/{id}/drafts","/api/v1/catalog/tests/{id}/drafts/compare").authenticated()
                .requestMatchers(HttpMethod.GET,"/api/v1/catalog/parameters",
                    "/api/v1/catalog/parameters/{id}/revisions","/api/v1/catalog/parameters/{id}/usage",
                    "/api/v1/catalog/parameters/{id}/compare").authenticated()
                .requestMatchers(HttpMethod.POST,"/api/v1/catalog/parameters",
                    "/api/v1/catalog/parameters/{id}/revisions").authenticated()
                .requestMatchers(HttpMethod.GET,"/api/v1/catalog/references",
                    "/api/v1/catalog/references/{id}/revisions","/api/v1/catalog/references/{id}/impact",
                    "/api/v1/catalog/references/{id}/compare").authenticated()
                .requestMatchers(HttpMethod.POST,"/api/v1/catalog/references",
                    "/api/v1/catalog/references/{id}/revisions").authenticated()
                .requestMatchers(HttpMethod.GET,"/api/v1/catalog/specimens",
                    "/api/v1/catalog/specimens/{id}/revisions","/api/v1/catalog/specimens/{id}/usage",
                    "/api/v1/catalog/specimens/{id}/compare").authenticated()
                .requestMatchers(HttpMethod.POST,"/api/v1/catalog/specimens",
                    "/api/v1/catalog/specimens/{id}/revisions").authenticated()
                .requestMatchers(HttpMethod.GET,"/api/v1/catalog/containers",
                    "/api/v1/catalog/containers/{id}/revisions","/api/v1/catalog/containers/{id}/usage",
                    "/api/v1/catalog/containers/{id}/compare").authenticated()
                .requestMatchers(HttpMethod.POST,"/api/v1/catalog/containers",
                    "/api/v1/catalog/containers/{id}/revisions").authenticated()
                .requestMatchers(HttpMethod.GET,"/api/v1/catalog/turnaround-settings",
                    "/api/v1/catalog/turnaround-settings/compare").authenticated()
                .requestMatchers(HttpMethod.POST,"/api/v1/catalog/turnaround-settings/organization",
                    "/api/v1/catalog/turnaround-settings/branch",
                    "/api/v1/catalog/turnaround-settings/branch/restore").authenticated()
                .requestMatchers(HttpMethod.GET,"/api/v1/billing/settings",
                    "/api/v1/billing/settings/compare").authenticated()
                .requestMatchers(HttpMethod.POST,"/api/v1/billing/settings/organization",
                    "/api/v1/billing/settings/branch",
                    "/api/v1/billing/settings/branch/restore",
                    "/api/v1/billing/settings/simulate").authenticated()
                .requestMatchers(HttpMethod.GET,"/api/v1/billing/synthetic/estimates/{id}",
                    "/api/v1/billing/synthetic/availability",
                    "/api/v1/billing/synthetic/orders","/api/v1/billing/synthetic/methods",
                    "/api/v1/billing/synthetic/invoices","/api/v1/billing/synthetic/invoices/{id}",
                    "/api/v1/billing/synthetic/invoices/{id}/events","/api/v1/billing/synthetic/collections",
                    "/api/v1/billing/synthetic/files/{id}").authenticated()
                .requestMatchers(HttpMethod.POST,"/api/v1/billing/synthetic/quote",
                    "/api/v1/billing/synthetic/estimates/{id}/quote","/api/v1/billing/synthetic/estimates/{id}/issue",
                    "/api/v1/billing/synthetic/invoices","/api/v1/billing/synthetic/invoices/{id}/payments",
                    "/api/v1/billing/synthetic/invoices/{id}/payments/{payment}/refunds",
                    "/api/v1/billing/synthetic/invoices/{id}/adjustments",
                    "/api/v1/billing/synthetic/invoices/{id}/cancel").authenticated()
                .requestMatchers(HttpMethod.POST,"/api/v1/catalog/tests/{id}/drafts").authenticated()
                .requestMatchers(HttpMethod.GET,"/api/v1/catalog/tests/{id}/drafts/{draftId}/formula-preview").authenticated()
                .requestMatchers(HttpMethod.POST,"/api/v1/catalog/tests/{id}/drafts/{draftId}/formula-preview").authenticated()
                .requestMatchers(HttpMethod.POST,"/api/v1/catalog/tests/{id}/duplicate").authenticated()
                .requestMatchers(HttpMethod.POST,"/api/v1/catalog/departments","/api/v1/catalog/tests").authenticated()
                .requestMatchers(HttpMethod.PATCH,"/api/v1/catalog/departments/{id}","/api/v1/catalog/tests/{id}").authenticated()
                .requestMatchers(HttpMethod.GET,
                    "/api/v1/catalog/price-drafts/branches",
                    "/api/v1/catalog/price-drafts/items",
                    "/api/v1/catalog/price-drafts/categories",
                    "/api/v1/catalog/price-drafts/schedules",
                    "/api/v1/catalog/price-drafts/schedules/{listId}/history",
                    "/api/v1/catalog/price-drafts/compare",
                    "/api/v1/catalog/package-drafts",
                    "/api/v1/catalog/package-drafts/available-tests",
                    "/api/v1/catalog/package-drafts/available-parameters",
                    "/api/v1/catalog/package-drafts/{groupId}/history",
                    "/api/v1/catalog/package-drafts/revisions/{revisionId}/preview",
                    "/api/v1/catalog/package-drafts/{groupId}/diff",
                    "/api/v1/catalog/package-drafts/{groupId}/profile-diff",
                    "/api/v1/billing/discount-drafts",
                    "/api/v1/billing/discount-drafts/branches",
                    "/api/v1/billing/discount-drafts/restrictions",
                    "/api/v1/billing/discount-drafts/{definitionId}/history",
                    "/api/v1/billing/discount-drafts/{definitionId}/audit").authenticated()
                .requestMatchers(HttpMethod.POST,
                    "/api/v1/catalog/price-drafts/categories",
                    "/api/v1/catalog/price-drafts/schedules",
                    "/api/v1/catalog/price-drafts/schedules/{listId}/preview",
                    "/api/v1/catalog/price-drafts/schedules/{listId}/revisions",
                    "/api/v1/catalog/package-drafts",
                    "/api/v1/catalog/package-drafts/{groupId}/revisions",
                    "/api/v1/billing/discount-drafts",
                    "/api/v1/billing/discount-drafts/{definitionId}/revisions",
                    "/api/v1/billing/discount-drafts/{definitionId}/preview",
                    "/api/v1/billing/discount-drafts/{definitionId}/restrictions",
                    "/api/v1/billing/discount-drafts/restrictions/{restrictionId}/revoke").authenticated()
                .requestMatchers(HttpMethod.PATCH,
                    "/api/v1/catalog/price-drafts/categories/{id}",
                    "/api/v1/catalog/price-drafts/schedules/{listId}",
                    "/api/v1/catalog/package-drafts/{groupId}",
                    "/api/v1/access/roles/{roleId}/active").authenticated()
                .requestMatchers(HttpMethod.GET,
                    "/api/v1/access/permissions",
                    "/api/v1/access/assignment-scopes",
                    "/api/v1/access/roles",
                    "/api/v1/access/roles/{roleId}/impact",
                    "/api/v1/access/employees/{employeeId}/effective",
                    "/api/v1/access/history").authenticated()
                .requestMatchers(HttpMethod.POST,
                    "/api/v1/access/roles",
                    "/api/v1/access/roles/copy",
                    "/api/v1/access/employees/{employeeId}/branches",
                    "/api/v1/access/employees/{employeeId}/grants",
                    "/api/v1/access/grants/{grantId}/revoke",
                    "/api/v1/access/employees/{employeeId}/restrictions",
                    "/api/v1/access/restrictions/{restrictionId}/remove").authenticated()
                .requestMatchers(HttpMethod.PUT,
                    "/api/v1/access/roles/{roleId}",
                    "/api/v1/access/employees/{employeeId}/branch-roles",
                    "/api/v1/access/employees/{employeeId}/org-roles").authenticated()
                .requestMatchers(HttpMethod.GET,"/api/v1/worklist","/api/v1/worklist/departments","/api/v1/order-items/{id}/results",
                    "/api/v1/order-items/{id}/result-draft").authenticated()
                .requestMatchers(HttpMethod.GET,"/api/v1/clinical-review/availability","/api/v1/clinical-review/queue",
                    "/api/v1/clinical-review/departments","/api/v1/clinical-review/settings","/api/v1/order-items/{id}/clinical-review",
                    "/api/v1/order-items/{id}/clinical-decisions","/api/v1/order-items/{id}/synthetic-report-eligibility").authenticated()
                .requestMatchers(HttpMethod.PUT,"/api/v1/clinical-review/settings").authenticated()
                .requestMatchers(HttpMethod.GET,"/api/v1/dashboard","/api/v1/audit-events",
                    "/api/v1/admin/jobs","/api/v1/admin/backups").authenticated()
                .requestMatchers(HttpMethod.POST,"/api/v1/admin/jobs/{id}/retry").authenticated()
                .requestMatchers(HttpMethod.GET,"/api/v1/reports","/api/v1/reports/ready",
                    "/api/v1/reports/settings","/api/v1/reports/{id}/file").authenticated()
                .requestMatchers(HttpMethod.POST,"/api/v1/reports","/api/v1/reports/preview",
                    "/api/v1/reports/settings","/api/v1/reports/settings/preview",
                    "/api/v1/reports/{id}/generate").authenticated()
                .requestMatchers(HttpMethod.POST,"/api/v1/order-items/{id}/clinical-decisions").authenticated()
                .requestMatchers(HttpMethod.PUT,"/api/v1/order-items/{id}/result-draft").authenticated()
                .requestMatchers(HttpMethod.POST,"/api/v1/order-items/{id}/result-preview",
                    "/api/v1/order-items/{id}/submit").authenticated()
                .anyRequest().denyAll())
            .addFilterBefore(new OriginCheck(errors),CsrfFilter.class)
            .addFilterBefore(new TicketFilter(sessions,errors),AnonymousAuthenticationFilter.class)
            .logout(logout -> logout.disable())
            .requestCache(cache -> cache.disable())
            .exceptionHandling(handler -> handler
                .authenticationEntryPoint((request, response, e) -> errors.write(response, HttpStatus.UNAUTHORIZED))
                .accessDeniedHandler((request, response, e) -> errors.write(response, HttpStatus.FORBIDDEN)))
            .build();
    }

    private static class OriginCheck extends OncePerRequestFilter {
        private final ApiErrors errors;
        OriginCheck(ApiErrors errors) { this.errors = errors; }

        @Override
        protected void doFilterInternal(HttpServletRequest req, HttpServletResponse res, FilterChain chain)
                throws ServletException, IOException {
            String origin = req.getHeader("Origin");
            if (!Set.of("GET","HEAD","OPTIONS").contains(req.getMethod()) && origin != null) {
                String expected = req.getScheme() + "://" + req.getHeader("Host");
                if (!origin.equalsIgnoreCase(expected)) {
                    errors.write(res,HttpStatus.FORBIDDEN);
                    return;
                }
            }
            chain.doFilter(req,res);
        }
    }

    private static class TicketFilter extends OncePerRequestFilter {
        private final SessionService sessions;
        private final ApiErrors errors;
        TicketFilter(SessionService sessions, ApiErrors errors) {
            this.sessions = sessions;
            this.errors = errors;
        }

        @Override
        protected void doFilterInternal(HttpServletRequest req, HttpServletResponse res, FilterChain chain)
                throws ServletException, IOException {
            String path = req.getServletPath();
            if (!Set.of(PUBLIC_GET).contains(path) && !Set.of(PUBLIC_POST).contains(path)) {
                var access = sessions.resolve(BrowserSession.ticket(req),BrowserSession.host(req));
                if (access != null) {
                    if (access.locked() && !path.equals("/api/v1/auth/unlock")) {
                        errors.write(res,HttpStatus.LOCKED);
                        return;
                    }
                    var context = SecurityContextHolder.createEmptyContext();
                    context.setAuthentication(UsernamePasswordAuthenticationToken.authenticated(access, null, List.of()));
                    SecurityContextHolder.setContext(context);
                }
            }
            chain.doFilter(req,res);
        }
    }
}
