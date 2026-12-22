import Std

namespace ExportCheck
-- Variables and projections have distinct identifiers. Each rule encodes
-- one justified functional dependency after ordinary equalities are solved.
abbrev Rule := List Nat × Nat
def ready (known : List Nat) (r : Rule) : Bool :=
  r.1.all fun x => decide (x ∈ known)

def close (seed : List Nat) (rules : List Rule) : List Nat :=
  match _h : rules.find? (ready seed) with
  | none => seed
  | some r => close (r.2 :: seed) (rules.erase r)
termination_by rules.length
decreasing_by
  have hr := List.mem_of_find?_eq_some _h
  rw [List.length_erase_of_mem hr]
  have : 0 < rules.length := List.length_pos_of_mem hr
  omega

def closed (p : Nat → Prop) (rules : List Rule) :=
  ∀ r ∈ rules, (∀ x ∈ r.1, p x) → p r.2

def least (seed : List Nat) (rules : List Rule) (out : List Nat) :=
  seed ⊆ out ∧ closed (· ∈ out) rules ∧
  ∀ p, (∀ i ∈ seed, p i) → closed p rules → ∀ i ∈ out, p i

theorem closure (seed : List Nat) (rules : List Rule) : least seed rules (close seed rules) := by
  fun_induction close seed rules with
  | case1 seed rules h =>
    refine ⟨fun _ m => m, ?_, fun _ h _ => h⟩
    intro r hr deps
    exact False.elim ((List.find?_eq_none.mp h r hr) (by simpa [ready] using deps))
  | case2 seed rules r h ih =>
    have mem := List.mem_of_find?_eq_some h
    have deps : ∀ i ∈ r.1, i ∈ seed := by simpa [ready] using List.find?_some h
    obtain ⟨incl, done, small⟩ := ih
    refine ⟨fun _ m => incl (List.mem_cons_of_mem _ m), ?_, ?_⟩
    · intro t ht req
      by_cases same : t = r
      · subst t
        exact incl (by simp)
      · exact done t ((List.mem_erase_of_ne same).mpr ht) req
    · intro p s c
      apply small p
      · intro x hx
        rcases List.mem_cons.mp hx with ex | inSeed
        · subst x
          exact c r mem fun i hi => s i (deps i hi)
        · exact s x inSeed
      · exact fun t ht => c t (List.mem_of_mem_erase ht)

-- The front end first identifies the local variables of an immutable
-- binding. 'whole' distinguishes a root binder from a pattern component.
structure Binding where
  finished : Bool
  whole : Bool
  functionType : Bool
  constrained : Nat → Bool
  positive : Nat → Bool

def eligible (b : Binding) (i : Nat) :=
  if b.constrained i then b.finished && b.whole && b.functionType
  else b.finished || b.positive i

theorem requiresFunction {b : Binding} {i : Nat}
    (c : b.constrained i = true) (h : eligible b i = true) :
    b.finished = true ∧ b.whole = true ∧ b.functionType = true := by
  simpa [eligible,c,and_assoc] using h

-- 'candidates' are independent parameters of the binding type, never
-- arbitrary variables found only in constraints. 'exposed' includes
-- every free variable in both the type and the published requirements.
def roots (b : Binding) (fixed candidates : List Nat) :=
  fixed ++ candidates.filter (eligible b)

def accepts (b : Binding) (fixed candidates exposed : List Nat) (rules : List Rule) :=
  exposed.all fun i => decide (i ∈ close (roots b fixed candidates) rules)

-- Two solutions respecting every justified dependency and agreeing
-- on the actual parameters cannot disagree on an exposed type.
theorem unique {b : Binding} {fixed candidates exposed : List Nat} {rules : List Rule}
    (ok : accepts b fixed candidates exposed rules = true)
    (x y : Nat → α) (same : ∀ i ∈ roots b fixed candidates, x i = y i)
    (functional : closed (fun i => x i = y i) rules) :
    ∀ i ∈ exposed, x i = y i := by
  intro i m
  have h := of_decide_eq_true (List.all_eq_true.mp ok i m)
  exact (closure _ _).2.2 _ same functional i h

-- Merely occurring in the exported type is insufficient, even if the
-- unknown is listed as a candidate. No dependency supplies its value.
theorem noEscape {b : Binding} {fixed candidates exposed : List Nat}
    {rules : List Rule} {i : Nat} (m : i ∈ exposed) (openVar : i ∉ fixed)
    (ineligible : eligible b i = false) (free : ∀ r ∈ rules, r.2 ≠ i) :
    accepts b fixed candidates exposed rules = false := by
  apply Bool.eq_false_iff.mpr
  intro ok
  have h := of_decide_eq_true (List.all_eq_true.mp ok i m)
  have exclude : ∀ j ∈ roots b fixed candidates, j ≠ i := by
    rintro j mem rfl
    simp [roots,openVar,ineligible] at mem
  exact (closure _ _).2.2 (· ≠ i) exclude (fun r mr _ => free r mr) i h rfl

def start : Binding := ⟨false,true,false,fun _ => true,fun _ => true⟩
def ops : Binding := {start with finished := true}
#guard !accepts start [] [0] [0] []
#guard accepts start [0] [0] [0] []
#guard !accepts ops [] [0] [0] []
#guard !accepts {ops with whole := false, functionType := true} [] [0] [0] []
#guard accepts {ops with functionType := true} [] [0] [0,1] [([0],1)]
#guard !accepts {ops with functionType := true} [] [1] [0,1] [([0],1)]
#guard accepts {start with constrained := fun _ => false} [] [0] [0] []
end ExportCheck
