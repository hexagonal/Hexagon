import Std

namespace Determine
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

theorem independent {s t : List Nat} {rs rt : List Rule}
    (a : ∀ x, x ∈ s ↔ x ∈ t) (b : ∀ r, r ∈ rs ↔ r ∈ rt) (v : Nat) :
    v ∈ close s rs ↔ v ∈ close t rt := by
  obtain ⟨si,sc,sm⟩ := closure s rs
  obtain ⟨ti,tc,tm⟩ := closure t rt
  exact ⟨sm (· ∈ close t rt) (fun x h => ti ((a x).mp h)) (fun r h => tc r ((b r).mp h)) v,
    tm (· ∈ close s rs) (fun x h => si ((a x).mpr h)) (fun r h => sc r ((b r).mpr h)) v⟩

-- If two instantiations meet every stated dependency and agree on the
-- observable interface, they agree on all determined variables.
theorem determined {T : Type} (a b : Nat → T) (s : List Nat) (rs : List Rule)
    (same : ∀ i ∈ s, a i = b i) (law : closed (fun i => a i = b i) rs) :
    ∀ i ∈ close s rs, a i = b i := (closure s rs).2.2 _ same law

-- Variable 0 is the collection, 1 its element type. No reverse edge.
#guard 1 ∈ close [0] [([0],1)]
#guard 0 ∉ close [1] [([0],1)]
#guard 2 ∈ close [0,3] [([1,3],2),([0],1)]
#guard 2 ∉ close [0] [([1,3],2),([0],1)]
#guard 1 ∉ close [] [([0],1),([1],0)]

inductive Collection | string | vectorChar deriving DecidableEq
def item (_ : Collection) := "Char"
theorem noInverse : ¬ ∃ f : String → Collection, ∀ c, f (item c) = c := by
  rintro ⟨f,h⟩
  have x : Collection.string = Collection.vectorChar := (h .string).symm.trans (h .vectorChar)
  cases x
end Determine
