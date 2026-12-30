import Methods.Routes
namespace CallStudy
namespace Dotted
open Routes Visible Shape Schedule Solver

-- Once the name is read, every admissible early solution has the same
-- operation and satisfies its hard equations. Directed fits and ordinary
-- type-class and effect obligations still need their own checks.
theorem committed (b : BestEarly ps js s) (j : Job.name (task x) ∈ js)
    (k : Lookup.head (act s x.receiver) = some n) :
    ∃ op, (op ∈ x.claims n ∧ ∀ q ∈ x.claims n, q = op) ∧
      ∀ u, modelsAll true ps js u →
        route u x = some op ∧ solves u (x.signature n op) := by
  have facts (u : Sub) (m : modelsAll true ps js u) :
      ∃ op, choose (x.claims n) = some op ∧ solves u (x.signature n op) := by
    have a : Lookup.met true u (task x) := m.2 _ j
    have h := readOnce (b.2 u m) _ k
    simp only [Lookup.met, Lookup.readAt, task, h] at a
    cases c : choose (x.claims n) <;> simp_all
  obtain ⟨op,w,_⟩ := facts s b.1
  refine ⟨op,(unique _ _).mp w,fun u m => ?_⟩
  obtain ⟨q,z,r⟩ := facts u m
  rw [w] at z
  cases z
  exact ⟨by simp [route,readOnce (b.2 u m) _ k,w],r⟩

-- Interface to a checking pass. Nothing can be lowered on an absent
-- certificate. A successful effect can be polymorphic (an effect ID).
structure Evidence where
  implementation : Nat
  effect : Nat
  deriving DecidableEq, Repr

structure Call where
  site : Site
  validate : Op → Option Evidence

def lower (s : Sub) (c : Call) : Option (Op × Evidence) := do
  let op ← route s c.site
  let cert ← c.validate op
  return (op,cert)

theorem exactCall (s : Sub) (c : Call) (op : Op) (v : Evidence) :
    lower s c = some (op,v) ↔ route s c.site = some op ∧ c.validate op = some v := by
  simp [lower,Option.bind_eq_some_iff]

theorem noFallback (h : route s c.site = some op) (bad : c.validate op = none) :
    lower s c = none := by simp [lower,h,bad]

def emit (s : Sub) : List Call → Option (List (Op × Evidence))
 | [] => some []
 | c::cs => do
   let a ← lower s c
   let tail ← emit s cs
   return a::tail

def covered (s : Sub) : List Call → List (Op × Evidence) → Prop
 | [], [] => True
 | c::cs, (op,v)::out => route s c.site = some op ∧ c.validate op = some v ∧ covered s cs out
 | _, _ => False

theorem noDroppedCalls (s : Sub) (cs : List Call) (out : List (Op × Evidence)) :
    emit s cs = some out ↔
    covered s cs out := by
  induction cs generalizing out with
  | nil => cases out <;> simp [emit,covered]
  | cons c cs ih =>
    cases out with
    | nil => simp [emit,covered,Option.bind_eq_some_iff]
    | cons a out =>
      rcases a with ⟨op,v⟩
      simp [emit,covered,Option.bind_eq_some_iff,ih,exactCall,and_assoc]

-- A separate small effect model. Here a certificate carries a world-effect
-- bit, not the whole effect system. One unresolved child blocks the whole
-- summary, even under an already effectful sibling.
def world (out : List (Op × Evidence)) : Bool :=
  out.any fun p => p.2.effect != 0

def summary (s : Sub) (cs : List Call) : Option Bool := (emit s cs).map world

theorem knownEffects (s : Sub) (cs : List Call) (w : Bool) :
    summary s cs = some w ↔ ∃ out, covered s cs out ∧ world out = w := by
  simp only [summary,Option.map_eq_some_iff,noDroppedCalls]

theorem pendingBlocks (s : Sub) (cs : List Call) (p : c ∈ cs)
    (h : lower s c = none) : summary s cs = none := by
  suffices emit s cs = none by simp [summary,this]
  induction cs with
  | nil => simp at p
  | cons x xs ih =>
    rcases List.mem_cons.mp p with e|m
    · subst x; simp [emit,h]
    · simp [emit,ih m]

end Dotted
end CallStudy
