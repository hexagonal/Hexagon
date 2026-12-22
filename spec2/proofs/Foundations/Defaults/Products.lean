import Foundations.Defaults.Boundary
namespace LocalDefaults

-- A caller may supply an arbitrarily large structure at every slot.
-- Checking a closed subject succeeds exactly when it has no residual leaves.
def groundCheck (d : DB) (a : Nat → Subject) (gs : List Goal) :=
  needs d (edit a gs) = []
theorem ground (d : DB) (a : Nat → Subject) (gs : List Goal) :
    groundCheck d a gs ↔ ∀ x ∈ needs d gs, expand d a x = [] := by
  unfold groundCheck
  rw [allSub]
  exact List.flatMap_eq_nil_iff

def canonical (p : Plan) (a : Nat → Subject) (i : Nat) :=
  if p.keep i then a i else Subject.atom (.witness (p.kind i))

-- No need to search over fillings, even if a legal filling is itself
-- a deep product or a nominal instance with many obligations.
theorem structuralCallers {d : DB} {p : Plan} {gs : List Goal} (ok : accept d p gs = true)
    (a : Nat → Subject) :
    (groundCheck d a (publish p gs) → groundCheck d (canonical p a) gs) ∧
    (groundCheck d a (publish p gs) ↔
      ∃ b, (∀ i, p.keep i = true → b i = a i) ∧ groundCheck d b gs) := by
  have fwd (q : groundCheck d a (publish p gs)) : groundCheck d (canonical p a) gs := by
    rw [ground,residual d p gs ok] at q
    rw [ground]
    intro x m
    have h := (Bool.and_eq_true_iff.mp (List.all_eq_true.mp ok x m)).1
    cases x with
    | missing => cases h
    | ask i c =>
      cases e : p.keep i
      · simp [available,e] at h
        simp [expand,canonical,e,resolve,h]
      · simpa [expand,canonical,e] using q _ (List.mem_filter.mpr ⟨m,e⟩)
  refine ⟨fwd,fun h => ⟨canonical p a,fun i e => by simp [canonical,e],fwd h⟩,?_⟩
  rintro ⟨b,agree,h⟩
  rw [ground,residual d p gs ok]
  intro x m
  obtain ⟨m,e⟩ := List.mem_filter.mp m
  have z := (ground d b gs).mp h x m
  cases x with
  | missing => exact z
  | ask i c => simpa [expand,agree i e] using z

def ids : Subject → List Nat
  | .var i => [i]
  | .atom _ => []
  | .wrap _ t => ids t
  | .join _ l r => ids l ++ ids r

theorem retain (p : Plan) (t : Subject) :
    ids (sub (fill p) t) = (ids t).filter p.keep := by
  induction t with
  | var i => cases h : p.keep i <;> simp [sub,fill,h,ids]
  | _ => simp_all [sub,ids]

theorem noAmbiguity {s : Scope} {d : DB} {gs out : List Goal}
    (ok : finish s d gs = some out) {g : Goal} (m : g ∈ out) {i : Nat} (v : i ∈ ids g.1) :
    i ∈ known s := by
  unfold finish at ok
  split at ok
  · cases ok
    obtain ⟨⟨t,c⟩,_,rfl⟩ := List.mem_map.mp m
    change i ∈ ids (sub (fill (plan s)) t) at v
    rw [retain] at v
    exact of_decide_eq_true (List.mem_filter.mp v).2
  · contradiction

-- A row exclusion on a free slot is downward closed when the slot is
-- filled with the empty row. The same slot may have many exclusions.
def lacks (labels : Subject → List String) (a : Nat → Subject) (xs : List (Nat × String)) :=
  ∀ x ∈ xs, x.2 ∉ labels (a x.1)
theorem exclusions (labels : Subject → List String)
    (empty : labels (.atom (.witness .row)) = []) (p : Plan) (xs : List (Nat × String))
    (rows : ∀ x ∈ xs, p.kind x.1 = .row) (a : Nat → Subject) :
    lacks labels (canonical p a) xs ↔
      ∀ x ∈ xs, p.keep x.1 = true → x.2 ∉ labels (a x.1) := by
  constructor
  · intro h x m k
    simpa [canonical,k] using h x m
  · intro h x m
    cases k : p.keep x.1
    · simp [canonical,k,rows x m,empty]
    · simpa [canonical,k] using h x m k

-- Ordered, completed product semantics. A field may be anywhere in
-- the caller's row. The comparison runs on the complete product.
open Observe (Ops)
def settings (b : Subject) : Subject := .join "onClick" (.wrap "Option" b) (.var 0)
def edited : List Goal := [(settings (.var 1),"Eq")]
def exported : List Goal := [(settings (.atom (.witness .value)),"Eq")]
def settingsScope : Scope := ⟨[0],[],fun i => if i = 0 then .row else .value,[],[]⟩

theorem wholeSettings {d : DB} (ok : accept d (plan settingsScope) edited = true)
    (a : Nat → Subject) (l : Ops L) (r : Ops R) (f : Ops A) (u : Ops Unit) (x y : L × R) :
    finish settingsScope d edited = some exported ∧
    (groundCheck d a exported ↔ ∃ b, (∀ i, (plan settingsScope).keep i = true → b i = a i) ∧
      groundCheck d b edited) ∧
    (Observe.settings l r f).eq (Observe.clear x) (Observe.clear y) =
      (Observe.settings l r u).eq (Observe.clear x) (Observe.clear y) := by
  have e : publish (plan settingsScope) edited = exported := by decide +kernel
  have h : ready settingsScope = true := rfl
  exact ⟨by simp only [finish,h,ok,Bool.and_self,ite_true,e],
    by rw [← e]; exact (structuralCallers ok a).2, (Observe.sameSettings l r f u x y).1⟩

-- Any number of nested products, options and vectors. A relation is
-- supplied for each variable. A defaulted variable contributes no pairs.
-- Uniform nominal wrappers require separate instance bodies (see imported).
def interpret (p : Plan) (vis : Nat → Bridge.PublicOps) (fixed : Atom → Bridge.PublicOps)
    (alt : Nat → Bridge.PublicOps) (form : String → Bridge.Form) : Subject → Bridge.Pack
  | .var i => if p.keep i then Bridge.fixed (vis i).ops else
      ⟨_,_,(alt i).ops,(fixed (.witness (p.kind i))).ops,Observe.never⟩
  | .atom a => Bridge.fixed (fixed a).ops
  | .wrap h t => Bridge.wrap (form h) (interpret p vis fixed alt form t)
  | .join n l r => Bridge.combine n (interpret p vis fixed alt form l) (interpret p vis fixed alt form r)

theorem compatible (p : Plan) (vis : Nat → Bridge.PublicOps) (fixed : Atom → Bridge.PublicOps)
    (alt : Nat → Bridge.PublicOps) (form : String → Bridge.Form) (t : Subject) :
    Bridge.Good (interpret p vis fixed alt form t) := by
  induction t with
  | var i =>
    simp only [interpret]
    split
    · exact Observe.identical _
    · exact Observe.emptyRel _ _
  | atom => exact Observe.identical _
  | wrap h _ ih => exact Bridge.wrapGood ih (form h)
  | join n _ _ l r => exact Observe.joinLift l r n

-- Construct the value, then use a separately written observer. No premise
-- about syntactic emptiness or about how the observer uses its argument.
theorem productRun (p : Plan) (vis : Nat → Bridge.PublicOps) (fixed : Atom → Bridge.PublicOps)
    (alt : Nat → Bridge.PublicOps) (form : String → Bridge.Form) (t : Subject)
    (make : Param.Tm Param.Dict .hole) (read : Param.Helper .bool) (dev : Bool) (n : Nat) :
    let v := interpret p vis fixed alt form t
    Param.seqR (Param.eval dev n (Param.dict v.f) make) (Param.useH read dev n v.f) =
    Param.seqR (Param.eval dev n (Param.dict v.g) make) (Param.useH read dev n v.g) := by
  let v := interpret p vis fixed alt form t
  have h := compatible p vis fixed alt form t
  have r : Param.Sim .exact v.R (Param.eval dev n (Param.dict v.f) make)
      (Param.eval dev n (Param.dict v.g) make) :=
    Param.fundamental make dev (.inl rfl) (Param.evidence h)
  exact Param.exactEq (Param.seqSim r fun _ _ e => Param.consumer read dev n h e)
end LocalDefaults
