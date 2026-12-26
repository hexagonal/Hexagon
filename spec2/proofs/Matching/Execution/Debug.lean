import Matching.Execution.Source

/- A view may contain debug code. Its reached diagnostic prefix can
   finish normally, fault or diverge. On normal completion it cannot change
   the production value, mutate the surrounding state or cause rejection.
   The specification tracks first visits, but stores no computed values. -/
namespace Ordered
variable {V S E R : Type}

abbrev Diagnostics (V S E : Type) := Key → V → S → List E × Outcome Unit

def display (d : Diagnostics V S E) (k : Key) (x : V) (s : S)
    (continueWith : Unit → Report S E R) : Report S E R :=
  let a := d k x s
  tag k (emit a.1 (match a.2 with
    | .done _ => continueWith ()
    | .fault i => ⟨[],s,.fault i⟩
    | .diverges => ⟨[],s,.diverges⟩))

def debugSpec (w : World V) (d : Diagnostics V S E) :
    Plan V S E R → List Key → Report S E R
  | .stop s out, _ => ⟨[],s,out⟩
  | .log es p, seen => emit es (debugSpec w d p seen)
  | .ask k x s next, seen =>
    let proceed := fun (past : List Key) =>
      match w.view k.id x with
      | .done y => debugSpec w d (next y) past
      | .fault i => ⟨[],s,.fault i⟩
      | .diverges => ⟨[],s,.diverges⟩
    if k ∈ seen then proceed seen else display d k x s (fun _ => proceed (k::seen))

def debugRun (w : World V) (d : Diagnostics V S E) :
    Plan V S E R → Cache V → Report S E R
  | .stop s out, _ => ⟨[],s,out⟩
  | .log es p, c => emit es (debugRun w d p c)
  | .ask k x s next, c =>
    match get k c with
    | some y => debugRun w d (next y) c
    | none => display d k x s fun _ =>
      match w.view k.id x with
      | .done y => debugRun w d (next y) ((k,y)::c)
      | .fault i => ⟨[],s,.fault i⟩
      | .diverges => ⟨[],s,.diverges⟩

theorem debugSimulation (w : World V) (d : Diagnostics V S E)
    (p : Plan V S E R) (c : Cache V) (hp : Valid w p) (hc : Sound w c) :
    debugRun w d p c = debugSpec w d p (keys c) := by
  induction p generalizing c with
  | stop => rfl
  | log es p ih => simp only [debugRun,debugSpec,ih c hp hc]
  | ask k x s next ih =>
    obtain ⟨pos,branches⟩ := hp
    cases f : get k c with
    | some y =>
      have mem : k ∈ keys c := by
        apply Decidable.byContradiction
        intro hn
        have no := (absent k c).mpr hn
        rw [f] at no
        contradiction
      have eq := hit hc pos f
      simp only [debugRun,debugSpec,f,ite_eq_left mem,eq]
      exact ih y c (branches y eq) hc
    | none =>
      have fresh := (absent k c).mp f
      simp only [debugRun,debugSpec,f,ite_eq_right fresh]
      cases eq : w.view k.id x with
      | done y =>
        exact congrArg (display d k x s) (funext fun _ =>
          ih y _ (branches y eq) (install hc pos eq))
      | fault | diverges => rfl

theorem debugCorrect (w : World V) (d : Diagnostics V S E) (last : S → Action S E R)
    (as : List (Arm V S E R)) (s : S) :
    debugRun w d (compile w last as s) [] = debugSpec w d (compile w last as s) [] :=
  debugSimulation w d _ [] (compileValid ..) (emptySound w)

def silent : Diagnostics V S E := fun _ _ _ => ([],.done ())

theorem erase (w : World V) (p : Plan V S E R) (c : Cache V) :
    debugRun w silent p c = cached w p c := by
  induction p generalizing c with
  | stop => rfl
  | log es p ih => simp [debugRun,cached,ih]
  | ask k x s next ih =>
    cases f : get k c with
    | some y => simp [debugRun,cached,f,ih]
    | none =>
      cases eq : w.view k.id x <;> simp [debugRun,cached,display,silent,emit,tag,f,eq,ih]

end Ordered
